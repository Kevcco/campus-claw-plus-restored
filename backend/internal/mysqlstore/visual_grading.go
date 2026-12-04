package mysqlstore

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
	"strings"
)

//go:embed visual_grading.sql
var visualGradingDDL string

// Revalidate after native rendering and immediately before a paid send. The
// initial dispatch snapshot alone cannot authorize a student removed meanwhile.
func (s *Store) AuthorizeVisualSend(ctx context.Context, lease assignments.Lease) error {
	if s.VisualGradingEnabled {
		var mode string
		if err := s.DB.QueryRowContext(ctx, "SELECT mode FROM assignment_visual_jobs WHERE task_id=?", lease.TaskID).Scan(&mode); err != nil {
			return err
		}
		if mode == "auto" && !s.autoReady(ctx) {
			return identity.ErrUnavailable
		}
	}
	return s.workerTx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		now, err := s.assignmentNow(ctx, tx)
		if err != nil {
			return err
		}
		if err = workerAuthority(ctx, tx, lease, now); err != nil {
			return err
		}
		var n int
		err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM assignment_grading_jobs j
 JOIN tasks t ON t.id=j.task_id AND t.submission_id=j.submission_id
 JOIN assignments a ON a.id=j.assignment_id AND a.class_id=j.class_id AND a.version=j.assignment_version
 JOIN classes c ON c.id=j.class_id AND c.active
 JOIN users u ON u.id=j.student_id AND u.enabled AND u.role='student'
 JOIN class_memberships m ON m.user_id=u.id AND m.class_id=j.class_id AND m.active
 JOIN users teacher ON teacher.id=a.teacher_id AND teacher.enabled AND teacher.role='teacher'
 JOIN class_memberships tm ON tm.user_id=teacher.id AND tm.class_id=j.class_id AND tm.active
 WHERE j.task_id=? AND j.dispatch_epoch=? AND NOT t.cancel_requested`, lease.TaskID, lease.Epoch).Scan(&n)
		if err != nil {
			return err
		}
		if n != 1 {
			return assignments.ErrLeaseLost
		}
		return nil
	})
}

func (s *Store) InstallVisualGrading(ctx context.Context) error {
	for _, statement := range strings.Split(visualGradingDDL, ";") {
		if strings.TrimSpace(statement) != "" {
			if _, err := s.DB.ExecContext(ctx, statement); err != nil {
				return err
			}
		}
	}
	return s.CheckVisualGrading(ctx)
}
func (s *Store) CheckVisualGrading(ctx context.Context) error {
	files, e := s.DB.QueryContext(ctx, "SELECT file_id,original FROM assistant_visual_originals LIMIT 0")
	if e != nil {
		return e
	}
	if e = files.Close(); e != nil {
		return e
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT v.assignment_id,v.class_id,v.assignment_version,v.revision,v.mode,j.task_id,j.mode,r.report FROM assignment_visual_settings v JOIN assignment_grading_jobs g ON g.assignment_id=v.assignment_id JOIN assignment_visual_jobs j ON j.task_id=g.task_id LEFT JOIN assignment_visual_reports r ON r.task_id=j.task_id LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, "SELECT task_id,route FROM assignment_grading_routes LIMIT 0")
	if err != nil {
		return err
	}
	return rows.Close()
}

type VisualSettings struct {
	Mode          string `json:"mode"`
	Version       uint64 `json:"version"`
	Available     bool   `json:"available"`
	AutoAvailable bool   `json:"auto_available"`
}

func (s *Store) autoReady(ctx context.Context) bool {
	return s.VisualAutoApproved && s.VisualAutoGuard != nil && s.VisualAutoGuard(ctx)
}

func (s *Store) VisualSettings(ctx context.Context, p identity.Principal, id, mode string, expected uint64) (out VisualSettings, err error) {
	if p.Role != "teacher" {
		return out, identity.ErrForbidden
	}
	write := mode != ""
	autoReady := s.autoReady(ctx)
	if write && mode != "ocr" && mode != "vision" && mode != "auto" {
		return out, identity.ErrInvalid
	}
	if write && (!s.VisualGradingEnabled || mode == "auto" && !autoReady) {
		return out, identity.ErrUnavailable
	}
	out = VisualSettings{Mode: "ocr", Available: s.VisualGradingEnabled, AutoAvailable: autoReady}
	err = s.assignmentTx(ctx, p, write, func(ctx context.Context, tx *sql.Tx) error {
		a, e := visibleAssignment(ctx, tx, p, id, write)
		if e != nil {
			return e
		}
		if a.TeacherID != p.UserID {
			return identity.ErrForbidden
		}
		if !s.VisualGradingEnabled {
			return nil
		}
		e = tx.QueryRowContext(ctx, "SELECT mode,revision FROM assignment_visual_settings WHERE assignment_id=? AND class_id=? AND assignment_version=?", id, p.ClassID, a.Version).Scan(&out.Mode, &out.Version)
		if e != nil && !errors.Is(e, sql.ErrNoRows) {
			return materialError(ctx, e)
		}
		if !write {
			return nil
		}
		if out.Version != expected {
			return identity.ErrConflict
		}
		out.Mode = mode
		out.Version++
		_, e = tx.ExecContext(ctx, `INSERT INTO assignment_visual_settings(assignment_id,class_id,assignment_version,revision,mode) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE revision=VALUES(revision),mode=VALUES(mode)`, id, p.ClassID, a.Version, out.Version, mode)
		return materialError(ctx, e)
	})
	return
}
func bindVisualJob(ctx context.Context, tx *sql.Tx, task string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO assignment_visual_jobs(task_id,mode) SELECT j.task_id,COALESCE(v.mode,'ocr') FROM assignment_grading_jobs j LEFT JOIN assignment_visual_settings v ON v.assignment_id=j.assignment_id AND v.class_id=j.class_id AND v.assignment_version=j.assignment_version WHERE j.task_id=?`, task)
	return materialError(ctx, err)
}
func loadVisualDispatch(ctx context.Context, tx *sql.Tx, lease assignments.Lease, out *assignmentgrading.Dispatch) error {
	err := tx.QueryRowContext(ctx, "SELECT mode FROM assignment_visual_jobs WHERE task_id=?", lease.TaskID).Scan(&out.Mode)
	if errors.Is(err, sql.ErrNoRows) {
		out.Mode = "ocr"
		return nil
	}
	if err != nil {
		return err
	}
	if out.Mode == "ocr" {
		return nil
	}
	rows, err := tx.QueryContext(ctx, `SELECT f.id,f.name,f.media_type,f.size_bytes,f.sha256,f.extracted,f.original FROM assignment_files f JOIN submissions s ON s.id=f.submission_id AND s.assignment_id=f.assignment_id AND s.class_id=f.class_id AND s.student_id=f.student_id AND s.assignment_version=f.assignment_version WHERE s.id=? AND s.class_id=? AND s.student_id=? ORDER BY f.created_at,f.id`, lease.SubmissionID, out.ClassID, out.Snapshot.Resource.OwnerUserID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		file, e := scanAssignmentFile(rows, true)
		if e != nil {
			return e
		}
		out.Files = append(out.Files, file)
	}
	if len(out.Files) > 6 {
		return identity.ErrInvalid
	}
	return rows.Err()
}

func (s *Store) ReadVisualReport(ctx context.Context, p identity.Principal, submission string) (out *teachingskills.VisualReport, err error) {
	// Model suggestions remain teacher-only; student reads the separately published feedback.
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		if _, e := loadGradeSubject(ctx, tx, p, submission, false); e != nil {
			return e
		}
		if !s.VisualGradingEnabled {
			return nil
		}
		var raw []byte
		e := tx.QueryRowContext(ctx, `SELECT r.report FROM assignment_visual_reports r JOIN assignment_grading_jobs j ON j.task_id=r.task_id WHERE j.submission_id=? AND j.class_id=?`, submission, p.ClassID).Scan(&raw)
		if errors.Is(e, sql.ErrNoRows) {
			return nil
		}
		if e != nil {
			return e
		}
		var report teachingskills.VisualReport
		if teachingskills.DecodeVisualJSON(raw, &report) != nil {
			return identity.ErrUnavailable
		}
		out = &report
		return nil
	})
	return
}
func (s *Store) writeVisualReceipt(ctx context.Context, tx *sql.Tx, r assignments.Receipt, raw []byte) ([]byte, error) {
	var value teachingskills.VisualReceipt
	if teachingskills.DecodeVisualJSON(raw, &value) != nil || value.Kind != "visual_grading" || value.Report.Model != "qwen3-vl-plus" || value.Report.Mode != "vision" || (value.Report.Status != "manual_review" && value.Report.Status != "suggestion") || (value.Grade == nil) != (value.Report.Status == "manual_review") {
		return nil, identity.ErrInvalid
	}
	var mode string
	if err := tx.QueryRowContext(ctx, "SELECT mode FROM assignment_visual_jobs WHERE task_id=?", r.TaskID).Scan(&mode); err != nil {
		return nil, err
	}
	if mode != "vision" && mode != "auto" {
		return nil, identity.ErrInvalid
	}
	for _, page := range value.Report.Pages {
		var count int
		if page.Page < 1 || page.Page > 12 || len(page.SHA256) != 64 {
			return nil, identity.ErrInvalid
		}
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM assignment_files f JOIN assignment_grading_jobs j ON j.submission_id=f.submission_id AND j.class_id=f.class_id AND j.student_id=f.student_id AND j.assignment_id=f.assignment_id AND j.assignment_version=f.assignment_version WHERE j.task_id=? AND f.id=?`, r.TaskID, page.FileID).Scan(&count); err != nil {
			return nil, err
		}
		if count != 1 {
			return nil, identity.ErrInvalid
		}
	}
	report, err := json.Marshal(value.Report)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO assignment_visual_reports(task_id,report) VALUES(?,?)", r.TaskID, report)
	if err != nil {
		return nil, err
	}
	if value.Grade == nil {
		return nil, nil
	}
	return json.Marshal(value.Grade)
}
