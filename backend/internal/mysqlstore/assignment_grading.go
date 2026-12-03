package mysqlstore

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
 "github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

//go:embed assignment_grading.sql
var assignmentGradingDDL string

func (s *Store) InstallAssignmentGrading(ctx context.Context) error {
	for _, statement := range strings.Split(assignmentGradingDDL+";"+gradingRoutesDDL, ";") {
		if strings.TrimSpace(statement) == "" {
			continue
		}
		if _, err := s.DB.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	if err := s.installRubricRevisions(ctx); err != nil {
		return err
	}
	return s.CheckAssignmentGrading(ctx)
}

func (s *Store) CheckAssignmentGrading(ctx context.Context) error {
	rows, err := s.DB.QueryContext(ctx, `SELECT j.task_id,j.submission_id,j.assignment_id,j.class_id,j.student_id,j.attempt_id,
j.dispatch_epoch,j.grade_result,r.criteria FROM assignment_grading_jobs j JOIN assignment_rubrics r
USING(assignment_id,class_id,assignment_version,rubric_version) LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	state, err := s.rubricRevisionConstraint(ctx)
	if err != nil {
		return err
	}
	if state != "revisions" {
		return identity.ErrUnavailable
	}
	rows, err = s.DB.QueryContext(ctx, "SELECT task_id,route FROM assignment_grading_routes LIMIT 0")
	if err != nil {
		return err
	}
	return rows.Close()
}

func (s *Store) ReadAssignmentRubric(ctx context.Context, p identity.Principal, id string) (out assignmentgrading.RubricView, err error) {
	if err = assignments.Action(p, "teacher"); err != nil {
		return
	}
	if !assignments.ValidID(id) {
		return out, identity.ErrInvalid
	}
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		a, err := visibleAssignment(ctx, tx, p, id, false)
		if err != nil {
			return err
		}
		if a.TeacherID != p.UserID {
			return identity.ErrForbidden
		}
		out.AssignmentVersion = a.Version
		out.Criteria = []teachingskills.Criterion{}
		var raw []byte
		err = tx.QueryRowContext(ctx, "SELECT rubric_version,criteria FROM assignment_rubrics WHERE assignment_id=? AND class_id=? AND assignment_version=? ORDER BY rubric_version DESC LIMIT 1", id, p.ClassID, a.Version).Scan(&out.RubricVersion, &raw)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return materialError(ctx, err)
		}
		if out.RubricVersion < 1 || out.RubricVersion > 9007199254740991 || strictjson.Decode(raw, &out.Criteria) != nil || !(assignmentgrading.RubricInput{AssignmentVersion: a.Version, Criteria: out.Criteria}).Valid() {
			return identity.ErrUnavailable
		}
		return nil
	})
	return
}

func (s *Store) CreateAssignmentRubric(ctx context.Context, p identity.Principal, id string, input assignmentgrading.RubricInput) error {
	if err := assignments.Action(p, "teacher"); err != nil {
		return err
	}
	if !assignments.ValidID(id) || !input.Valid() {
		return identity.ErrInvalid
	}
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		a, err := visibleAssignment(ctx, tx, p, id, true)
		if err != nil {
			return err
		}
		if a.TeacherID != p.UserID {
			return identity.ErrForbidden
		}
		if a.Version != input.AssignmentVersion {
			return identity.ErrConflict
		}
		criteria, err := json.Marshal(input.Criteria)
		if err != nil {
			return identity.ErrInvalid
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO assignment_rubrics
 (assignment_id,class_id,assignment_version,rubric_version,criteria) VALUES(?,?,?,1,?)`, id, p.ClassID, a.Version, criteria)
		var dbErr *mysql.MySQLError
		if errors.As(err, &dbErr) && dbErr.Number == 1062 {
			return identity.ErrConflict
		}
		return materialError(ctx, err)
	})
}

func (s *Store) bindGradeJob(ctx context.Context, tx *sql.Tx, task, submission string, a assignments.Assignment, student string) error {
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return identity.ErrUnavailable
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO assignment_grading_jobs
 (task_id,submission_id,assignment_id,class_id,student_id,assignment_version,rubric_version,attempt_id)
 SELECT ?,?,assignment_id,class_id,?,assignment_version,rubric_version,?
 FROM assignment_rubrics WHERE assignment_id=? AND class_id=? AND assignment_version=? ORDER BY rubric_version DESC LIMIT 1`,
		task, submission, student, hex.EncodeToString(id[:]), a.ID, a.ClassID, a.Version)
 if err==nil&&s.PersonalModels {err=assistant.BindPersonalJob(ctx,tx,"grading",task,a.TeacherID,[]string{"chat","vision"})}
 return materialError(ctx, err)
}

func (s *Store) StartGrade(ctx context.Context, lease assignments.Lease) (out assignmentgrading.Dispatch, err error) {
	err = s.workerTx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		v, err := s.workerLocked(ctx, tx, lease.TaskID)
		if err != nil {
			return err
		}
		now, err := s.assignmentNow(ctx, tx)
		if err != nil {
			return err
		}
		if err = workerAuthority(ctx, tx, lease, now); err != nil {
			return err
		}
		if v.Delivery != "leased" || v.Task.CancelRequested {
			return assignments.ErrLeaseLost
		}
		var rubric []byte
		var dispatched bool
		var assignmentVersion uint64
		err = tx.QueryRowContext(ctx, `SELECT j.attempt_id,j.class_id,j.student_id,a.description,s.answer,r.criteria,
 j.rubric_version,j.assignment_version,j.dispatch_epoch IS NOT NULL,a.teacher_id
 FROM assignment_grading_jobs j JOIN assignment_rubrics r USING(assignment_id,class_id,assignment_version,rubric_version)
 JOIN submissions s ON s.id=j.submission_id AND s.assignment_id=j.assignment_id AND s.class_id=j.class_id
 AND s.student_id=j.student_id AND s.assignment_version=j.assignment_version
 JOIN assignments a ON a.id=j.assignment_id AND a.class_id=j.class_id AND a.version=j.assignment_version
 JOIN classes c ON c.id=j.class_id AND c.active
 WHERE j.task_id=? AND j.submission_id=?
 AND EXISTS (SELECT 1 FROM class_memberships m JOIN users u ON u.id=m.user_id
 WHERE m.class_id=j.class_id AND m.user_id=j.student_id AND m.active AND u.enabled AND u.role='student')
 AND EXISTS (SELECT 1 FROM class_memberships m JOIN users u ON u.id=m.user_id
 WHERE m.class_id=j.class_id AND m.user_id=a.teacher_id AND m.active AND u.enabled AND u.role='teacher')
 FOR UPDATE`, lease.TaskID, lease.SubmissionID).
			Scan(&out.AttemptID, &out.ClassID, &out.Snapshot.Resource.OwnerUserID, &out.Snapshot.Question,
				&out.Snapshot.Answer, &rubric, &out.Snapshot.RubricVersion, &assignmentVersion, &dispatched,&out.ModelOwner)
		if errors.Is(err, sql.ErrNoRows) {
			return assignments.ErrLeaseLost
		}
		if err != nil {
			return materialError(ctx, err)
		}
  if s.PersonalModels {out.ModelVersions,err=assistant.LoadPersonalJob(ctx,tx,"grading",lease.TaskID,out.ModelOwner,[]string{"chat","vision"});if err!=nil{return err}}
  if dispatched {
			return assignmentgrading.ErrDispatchStarted
		}
		if strictjson.Decode(rubric, &out.Snapshot.Criteria) != nil ||
			!(assignmentgrading.RubricInput{AssignmentVersion: assignmentVersion, Criteria: out.Snapshot.Criteria}).Valid() {
			return identity.ErrConflict
		}
		out.Snapshot.SubmissionID = lease.SubmissionID
		if s.AssignmentFilesEnabled {
			out.ManualReview, err = manualAttachmentSubmission(ctx, tx, lease.SubmissionID)
			if err != nil {
				return err
			}
		}
		out.ManualReview = out.ManualReview || teachingskills.GradingContextTooLarge(out.Snapshot.Question, out.Snapshot.Answer, out.Snapshot.Criteria)
		if s.VisualGradingEnabled {
			if err = loadVisualDispatch(ctx, tx, lease, &out); err != nil {
				return err
			}
		}
		out.Snapshot.SubmissionVersion = 1 // Submission rows are immutable.
		out.Snapshot.Resource.Exists = true
		out.Snapshot.Resource.ClassID = out.ClassID
		_, err = tx.ExecContext(ctx, "UPDATE assignment_grading_jobs SET dispatch_epoch=? WHERE task_id=?", lease.Epoch, lease.TaskID)
		return materialError(ctx, err)
	})
	if err != nil {
		return assignmentgrading.Dispatch{}, err
	}
	if out.Mode == "auto" && !s.autoReady(ctx) {
		out.Mode = "manual"
		out.ManualReview = true
		out.Files = nil
	}
	return out, nil
}

func (s *Store) WriteGradeReceipt(ctx context.Context, tx *sql.Tx, receipt assignments.Receipt) error {
	if receipt.Status != "succeeded" {
		return nil
	}
	var criteriaJSON []byte
	var version uint64
	err := tx.QueryRowContext(ctx, `SELECT r.criteria,j.rubric_version
 FROM assignment_grading_jobs j JOIN assignment_rubrics r USING(assignment_id,class_id,assignment_version,rubric_version)
 WHERE j.task_id=? AND j.submission_id=? AND j.dispatch_epoch=? AND j.grade_result IS NULL FOR UPDATE`,
		receipt.TaskID, receipt.SubmissionID, receipt.Epoch).Scan(&criteriaJSON, &version)
	if err != nil {
		return err
	}
	var criteria []teachingskills.Criterion
	if s.VisualGradingEnabled && bytes.Contains(receipt.Payload, []byte(`"kind":"visual_grading"`)) {
		payload, e := s.writeVisualReceipt(ctx, tx, receipt, receipt.Payload)
		if e != nil {
			return e
		}
		if payload == nil {
			return nil
		}
		receipt.Payload = payload
	}
	if bytes.Equal(receipt.Payload, []byte(assignmentgrading.ManualReviewReceipt)) {
		manual := false
		if s.AssignmentFilesEnabled {
			manual, err = manualAttachmentSubmission(ctx, tx, receipt.SubmissionID)
			if err != nil {
				return err
			}
		}
		if !manual {
			var question, answer string
			err = tx.QueryRowContext(ctx, `SELECT a.description,s.answer FROM submissions s JOIN assignments a ON a.id=s.assignment_id AND a.class_id=s.class_id AND a.version=s.assignment_version WHERE s.id=?`, receipt.SubmissionID).Scan(&question, &answer)
			if err != nil {
				return materialError(ctx, err)
			}
			if strictjson.Decode(criteriaJSON, &criteria) != nil || !teachingskills.GradingContextTooLarge(question, answer, criteria) {
				return identity.ErrInvalid
			}
		}
		return nil // Processing completed; no model grade or invented score is written.
	}
	result, err := teachingskills.DecodeGradeResult(receipt.Payload)
	if err != nil || strictjson.Decode(criteriaJSON, &criteria) != nil ||
		!teachingskills.ValidGradeResult(result, teachingskills.GradeVersion{SubmissionID: receipt.SubmissionID,
			SubmissionVersion: 1, RubricVersion: version}, criteria) {
		return identity.ErrInvalid
	}
	row, err := tx.ExecContext(ctx, `UPDATE assignment_grading_jobs SET grade_result=?
 WHERE task_id=? AND submission_id=? AND dispatch_epoch=? AND grade_result IS NULL`,
		receipt.Payload, receipt.TaskID, receipt.SubmissionID, receipt.Epoch)
	if err != nil {
		return err
	}
	if n, err := row.RowsAffected(); err != nil || n != 1 {
		return assignments.ErrLeaseLost
	}
	return nil
}
