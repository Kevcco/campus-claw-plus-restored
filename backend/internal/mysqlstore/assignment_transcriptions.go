package mysqlstore

import (
	"context"
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"errors"
	"time"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed assignment_transcriptions.sql
var assignmentTranscriptionsDDL string

func (s *Store) InstallAssignmentTranscriptions(ctx context.Context) error {
	if _, e := s.DB.ExecContext(ctx, assignmentTranscriptionsDDL); e != nil {
		return e
	}
	return s.CheckAssignmentTranscriptions(ctx)
}
func (s *Store) CheckAssignmentTranscriptions(ctx context.Context) error {
	rows, e := s.DB.QueryContext(ctx, "SELECT file_id,attempt_id,state,model_text,current_text,revision,started_at,reason FROM assignment_file_transcriptions LIMIT 0")
	if e != nil {
		return e
	}
	return rows.Close()
}

type FileTranscription struct {
	State     string `json:"state"`
	Version   uint64 `json:"version"`
	Text      string `json:"text"`
	ModelText string `json:"model_text"`
	Reason    string `json:"reason"`
	Editable  bool   `json:"editable"`
	Available bool   `json:"available"`
	Attempt   string `json:"-"`
}

// Every operation rechecks live membership and file ownership in the same
// transaction as the state change. No model call holds a database transaction.
func (s *Store) FileTranscription(ctx context.Context, p identity.Principal, id, action string, version uint64, text string) (out FileTranscription, claimed bool, err error) {
	if !assignments.ValidFileIDs([]string{id}) || !utf8.ValidString(text) || utf8.RuneCountInString(text) > 20000 {
		return out, false, identity.ErrInvalid
	}
	write := action != "read"
	if write && p.Role != "student" {
		return out, false, identity.ErrForbidden
	}
	if !s.AssignmentTranscriptionsEnabled && write {
		return out, false, identity.ErrUnavailable
	}
	err = s.assignmentTx(ctx, p, write, func(ctx context.Context, tx *sql.Tx) error {
		var owner, kind string
		var submission sql.NullString
		var fileVersion, currentVersion uint64
		var deadline time.Time
		suffix := ""
		if write {
			suffix = " FOR UPDATE"
		}
		visible, args, e := assignmentaccess.CompatibleScope(ctx, tx, p)
		if e != nil {
			return materialError(ctx, e)
		}
		e = tx.QueryRowContext(ctx, `SELECT f.student_id,f.submission_id,f.media_type,f.assignment_version,a.version,a.deadline FROM assignment_files f JOIN assignments a ON a.id=f.assignment_id AND a.class_id=f.class_id WHERE `+visible+` AND f.id=? AND (f.student_id=? OR (?='teacher' AND f.submission_id IS NOT NULL))`+suffix, append(args, id, p.UserID, p.Role)...).Scan(&owner, &submission, &kind, &fileVersion, &currentVersion, &deadline)
		if e != nil {
			return materialError(ctx, e)
		}
		now, e := s.assignmentNow(ctx, tx)
		if e != nil {
			return e
		}
		out = FileTranscription{State: "none", Available: s.AssignmentTranscriptionsEnabled && (kind == "image/png" || kind == "image/jpeg")}
		out.Editable = out.Available && p.Role == "student" && owner == p.UserID && !submission.Valid && fileVersion == currentVersion && now.Before(deadline)
		if !s.AssignmentTranscriptionsEnabled {
			return nil
		}
		var started time.Time
		e = tx.QueryRowContext(ctx, "SELECT attempt_id,state,model_text,current_text,revision,started_at,reason FROM assignment_file_transcriptions WHERE file_id=?"+suffix, id).Scan(&out.Attempt, &out.State, &out.ModelText, &out.Text, &out.Version, &started, &out.Reason)
		exists := e == nil
		if e != nil && !errors.Is(e, sql.ErrNoRows) {
			return materialError(ctx, e)
		}
		if out.State == "running" && !now.Before(started.Add(90*time.Second)) {
			out.State = "failed"
			out.Reason = "interrupted"
		}
		if !write {
			return nil
		}
		if !out.Editable {
			return identity.ErrConflict
		}
		switch action {
		case "start":
			if exists {
				return nil
			}
			var random [16]byte
			if _, e = rand.Read(random[:]); e != nil {
				return identity.ErrUnavailable
			}
			out.Attempt = hex.EncodeToString(random[:])
			out.State = "running"
			out.Version = 1
			_, e = tx.ExecContext(ctx, "INSERT INTO assignment_file_transcriptions(file_id,attempt_id,state,model_text,current_text,revision,started_at,reason) VALUES(?,?,'running','','',1,?,'')", id, out.Attempt, now)
			if e != nil {
				return materialError(ctx, e)
			}
			_, e = tx.ExecContext(ctx, "UPDATE assignment_files SET extracted='' WHERE id=?", id)
			claimed = e == nil
			return materialError(ctx, e)
		case "edit":
			if !exists || out.State == "running" || version != out.Version {
				return identity.ErrConflict
			}
			_, e = tx.ExecContext(ctx, "UPDATE assignment_file_transcriptions SET current_text=?,state='edited',revision=revision+1 WHERE file_id=?", text, id)
			if e != nil {
				return materialError(ctx, e)
			}
			_, e = tx.ExecContext(ctx, "UPDATE assignment_files SET extracted=? WHERE id=?", text, id)
			out.State = "edited"
			out.Text = text
			out.Version++
			return materialError(ctx, e)
		case "authorize":
			if !exists || out.State != "running" {
				return identity.ErrConflict
			}
			return nil
		default:
			return identity.ErrInvalid
		}
	})
	if err != nil {
		claimed = false
	}
	return
}

func (s *Store) FinishFileTranscription(ctx context.Context, p identity.Principal, id, attempt, state, text, reason string) error {
	if (state != "succeeded" && state != "unreadable" && state != "failed") || !utf8.ValidString(text) || utf8.RuneCountInString(text) > 20000 {
		return identity.ErrInvalid
	}
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		// Lock the original first, exactly as submission/edit/removal do. A late
		// response can never overwrite a submitted answer or a newer student edit.
		var deadline, started time.Time
		var fv, av uint64
		var submission sql.NullString
		var storedAttempt, storedState string
		visible, args, e := assignmentaccess.CompatibleScope(ctx, tx, p)
		if e != nil {
			return materialError(ctx, e)
		}
		e = tx.QueryRowContext(ctx, `SELECT a.deadline,f.assignment_version,a.version,f.submission_id FROM assignment_files f JOIN assignments a ON a.id=f.assignment_id AND a.class_id=f.class_id WHERE `+visible+` AND f.id=? AND f.student_id=? FOR UPDATE`, append(args, id, p.UserID)...).Scan(&deadline, &fv, &av, &submission)
		if e != nil {
			return materialError(ctx, e)
		}
		now, e := s.assignmentNow(ctx, tx)
		if e != nil {
			return e
		}
		if p.Role != "student" || submission.Valid || fv != av || !now.Before(deadline) {
			return identity.ErrConflict
		}
		e = tx.QueryRowContext(ctx, "SELECT attempt_id,state,started_at FROM assignment_file_transcriptions WHERE file_id=? FOR UPDATE", id).Scan(&storedAttempt, &storedState, &started)
		if e != nil {
			return materialError(ctx, e)
		}
		if storedAttempt != attempt || storedState != "running" || !now.Before(started.Add(90*time.Second)) {
			return identity.ErrConflict
		}
		_, e = tx.ExecContext(ctx, "UPDATE assignment_file_transcriptions SET state=?,model_text=?,current_text=?,reason=?,revision=revision+1 WHERE file_id=?", state, text, text, reason, id)
		if e != nil {
			return materialError(ctx, e)
		}
		_, e = tx.ExecContext(ctx, "UPDATE assignment_files SET extracted=? WHERE id=?", text, id)
		return materialError(ctx, e)
	})
}
