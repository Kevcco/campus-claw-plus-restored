package mysqlstore

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed assignment_files.sql
var assignmentFilesDDL string

func (s *Store) InstallAssignmentFiles(ctx context.Context) error {
	_, err := s.DB.ExecContext(ctx, assignmentFilesDDL)
	if err != nil {
		return err
	}
	return s.CheckAssignmentFiles(ctx)
}
func (s *Store) CheckAssignmentFiles(ctx context.Context) error {
	rows, err := s.DB.QueryContext(ctx, "SELECT id,assignment_id,assignment_version,class_id,student_id,submission_id,name,media_type,size_bytes,sha256,original,extracted,created_at FROM assignment_files LIMIT 0")
	if err != nil {
		return err
	}
	return rows.Close()
}
func (s *Store) SaveAssignmentFile(ctx context.Context, p identity.Principal, id string, version uint64, f assignments.File) (out assignments.File, e error) {
	if e = assignments.Action(p, "student"); e != nil {
		return
	}
	if !assignments.ValidID(id) || version == 0 || len(f.Data) < 1 || len(f.Data) > 4<<20 || !assignments.Text(f.Name, 160) || strings.ContainsAny(f.Name, "/\\") || !utf8.ValidString(f.Text) || utf8.RuneCountInString(f.Text) > 100000 {
		return out, identity.ErrInvalid
	}
	hash := sha256.Sum256(f.Data)
	f.SHA256 = hex.EncodeToString(hash[:])
	f.Size = len(f.Data)
	e = s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		a, err := visibleAssignment(ctx, tx, p, id, true)
		if err != nil {
			return err
		}
		now, err := s.assignmentNow(ctx, tx)
		if err != nil {
			return err
		}
		deadline, _ := time.Parse(assignments.Timestamp, a.Deadline)
		if a.Version != version || !now.Before(deadline) {
			return identity.ErrConflict
		}
		out, err = scanAssignmentFile(tx.QueryRowContext(ctx, "SELECT "+assignmentFileColumns+" FROM assignment_files f WHERE class_id=? AND student_id=? AND assignment_id=? AND assignment_version=? AND submission_id IS NULL AND name=? AND sha256=?", p.ClassID, p.UserID, id, version, f.Name, f.SHA256), false)
		if err == nil {
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return materialError(ctx, err)
		}
		var count int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM assignment_files WHERE class_id=? AND student_id=? AND assignment_id=? AND submission_id IS NULL", p.ClassID, p.UserID, id).Scan(&count); err != nil {
			return materialError(ctx, err)
		}
		if count >= 6 {
			return identity.ErrConflict
		}
		var b [16]byte
		if _, err = rand.Read(b[:]); err != nil {
			return identity.ErrUnavailable
		}
		f.ID = hex.EncodeToString(b[:])
		_, err = tx.ExecContext(ctx, "INSERT INTO assignment_files(id,assignment_id,assignment_version,class_id,student_id,name,media_type,size_bytes,sha256,original,extracted,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", f.ID, id, version, p.ClassID, p.UserID, f.Name, f.MediaType, f.Size, f.SHA256, f.Data, f.Text, now)
		out = f
		out.Data = nil
		return materialError(ctx, err)
	})
	return
}
func scanAssignmentFile(row interface{ Scan(...any) error }, original bool) (f assignments.File, err error) {
	fields := []any{&f.ID, &f.Name, &f.MediaType, &f.Size, &f.SHA256, &f.Text}
	if original {
		fields = append(fields, &f.Data)
	}
	err = row.Scan(fields...)
	return
}

const assignmentFileColumns = "f.id,f.name,f.media_type,f.size_bytes,f.sha256,f.extracted"

func (s *Store) AssignmentFiles(ctx context.Context, p identity.Principal, id string, submitted bool) (out []assignments.File, e error) {
	out = []assignments.File{}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		var q string
		var args []any
		if submitted {
			filter, scope := submissionScope(p)
			args = append(scope, id)
			var found string
			if err := tx.QueryRowContext(ctx, "SELECT s.id"+submissionChain+" WHERE "+filter+" AND s.id=?", args...).Scan(&found); err != nil {
				return materialError(ctx, err)
			}
			q = "f.submission_id=? AND f.class_id=?"
			args = []any{id, p.ClassID}
		} else {
			if err := assignments.Action(p, "student"); err != nil {
				return err
			}
			if _, err := visibleAssignment(ctx, tx, p, id, false); err != nil {
				return err
			}
			q = "f.assignment_id=? AND f.class_id=? AND f.student_id=? AND f.submission_id IS NULL"
			args = []any{id, p.ClassID, p.UserID}
		}
		rows, err := tx.QueryContext(ctx, "SELECT "+assignmentFileColumns+" FROM assignment_files f WHERE "+q+" ORDER BY f.created_at,f.id", args...)
		if err != nil {
			return materialError(ctx, err)
		}
		defer rows.Close()
		for rows.Next() {
			f, err := scanAssignmentFile(rows, false)
			if err != nil {
				return materialError(ctx, err)
			}
			out = append(out, f)
		}
		return materialError(ctx, rows.Err())
	})
	return
}
func (s *Store) AssignmentFile(ctx context.Context, p identity.Principal, id string, remove bool) (out assignments.File, e error) {
	if !assignments.ValidFileIDs([]string{id}) {
		return out, identity.ErrInvalid
	}
	e = s.assignmentTx(ctx, p, remove, func(ctx context.Context, tx *sql.Tx) error {
		if remove && p.Role != "student" {
			return identity.ErrForbidden
		}
		scope := "f.class_id=? AND (f.student_id=? OR (?='teacher' AND f.submission_id IS NOT NULL))"
		suffix := ""
		if remove {
			scope = "f.class_id=? AND f.student_id=? AND ?='student' AND f.submission_id IS NULL"
			suffix = " FOR UPDATE"
		}
		visible, args, err := assignmentaccess.CompatibleScope(ctx, tx, p)
		if err != nil {
			return materialError(ctx, err)
		}
		out, err = scanAssignmentFile(tx.QueryRowContext(ctx, "SELECT "+assignmentFileColumns+",f.original FROM assignment_files f JOIN assignments a ON a.id=f.assignment_id AND a.class_id=f.class_id WHERE "+visible+" AND "+scope+" AND f.id=?"+suffix, append(args, p.ClassID, p.UserID, p.Role, id)...), true)
		if err != nil {
			return materialError(ctx, err)
		}
		if remove {
			_, err = tx.ExecContext(ctx, "DELETE FROM assignment_files WHERE id=? AND submission_id IS NULL", id)
		}
		return materialError(ctx, err)
	})
	return
}
func bindAssignmentFiles(ctx context.Context, tx *sql.Tx, p identity.Principal, assignment string, version uint64, submission string, ids []string) error {
	for _, id := range ids {
		result, err := tx.ExecContext(ctx, "UPDATE assignment_files SET submission_id=? WHERE id=? AND class_id=? AND student_id=? AND assignment_id=? AND assignment_version=? AND submission_id IS NULL", submission, id, p.ClassID, p.UserID, assignment, version)
		if err != nil {
			return materialError(ctx, err)
		}
		n, err := result.RowsAffected()
		if err != nil || n != 1 {
			return identity.ErrNotFound
		}
	}
	return nil
}

func (s *Store) assignmentFileAnswer(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, version uint64, in assignments.SubmitInput) (string, error) {
	if len(in.FileIDs) == 0 {
		return in.Answer, nil
	}
	files := []assignments.File{}
	for _, file := range in.FileIDs {
		var name, body string
		err := tx.QueryRowContext(ctx, "SELECT name,extracted FROM assignment_files WHERE id=? AND assignment_id=? AND assignment_version=? AND class_id=? AND student_id=? AND submission_id IS NULL FOR UPDATE", file, id, version, p.ClassID, p.UserID).Scan(&name, &body)
		if err != nil {
			return "", materialError(ctx, err)
		}
		files = append(files, assignments.File{Name: name, Text: body})
		if s.AssignmentTranscriptionsEnabled {
			var active int
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM assignment_file_transcriptions WHERE file_id=? AND state='running' AND started_at>UTC_TIMESTAMP(3)-INTERVAL 90 SECOND", file).Scan(&active); err != nil {
				return "", materialError(ctx, err)
			}
			if active != 0 {
				return "", identity.ErrConflict
			}
		}
	}
	answer, _ := composeAssignmentFileAnswer(in.Answer, files)
	return answer, nil
}

func composeAssignmentFileAnswer(input string, files []assignments.File) (string, bool) {
	parts := []string{}
	readable := strings.TrimSpace(input) != ""
	if readable {
		parts = append(parts, input)
	}
	for _, file := range files {
		name, body := file.Name, file.Text
		if strings.TrimSpace(body) == "" {
			notice := "【" + name + "】未识别出文字，教师需查看原件。以下建议仅基于可读内容，不代表附件全部正确。"
			if !strings.Contains(input, notice) {
				parts = append(parts, notice)
			}
			continue
		}
		readable = true
		if strings.Contains(input, body) {
			continue
		}
		parts = append(parts, "【"+name+"】\n"+body)
	}
	answer := strings.Join(parts, "\n\n")
	if !readable || !assignments.Text(answer, 20000) {
		if strings.TrimSpace(input) != "" {
			return input, true
		}
		return assignments.AttachmentReviewAnswer, true
	}
	return answer, false
}

func manualAttachmentSubmission(ctx context.Context, tx *sql.Tx, submission string) (bool, error) {
	rows, err := tx.QueryContext(ctx, `SELECT s.answer,f.name,f.extracted FROM assignment_files f JOIN submissions s
 ON s.id=f.submission_id AND s.assignment_id=f.assignment_id AND s.assignment_version=f.assignment_version AND s.class_id=f.class_id AND s.student_id=f.student_id
 WHERE s.id=?`, submission)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	var answer string
	files := []assignments.File{}
	for rows.Next() {
		var f assignments.File
		if err = rows.Scan(&answer, &f.Name, &f.Text); err != nil {
			return false, err
		}
		files = append(files, f)
	}
	if err = rows.Err(); err != nil {
		return false, err
	}
	if len(files) == 0 {
		return false, nil
	}
	if answer == assignments.AttachmentReviewAnswer {
		return true, nil
	}
	_, manual := composeAssignmentFileAnswer(answer, files)
	return manual, nil
}
