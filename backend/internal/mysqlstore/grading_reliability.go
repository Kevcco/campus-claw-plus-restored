package mysqlstore

import (
	"context"
	"database/sql"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

func (s *Store) GradingReliability(ctx context.Context, p identity.Principal, id string) (out gradereview.Reliability, err error) {
	if p.Role != "teacher" {
		return out, identity.ErrForbidden
	}
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		subject, e := loadGradeSubject(ctx, tx, p, id, false)
		if e != nil {
			return e
		}
		if subject.TeacherID != p.UserID {
			return identity.ErrForbidden
		}
		var view gradereview.View
		if e = readGradeView(ctx, tx, p, id, &view); e != nil {
			return e
		}
		var visual *teachingskills.VisualReport
		if s.VisualGradingEnabled {
			var raw []byte
			e = tx.QueryRowContext(ctx, `SELECT r.report FROM assignment_visual_reports r JOIN assignment_grading_jobs j ON j.task_id=r.task_id WHERE j.submission_id=? AND j.class_id=? AND j.assignment_version=?`, id, p.ClassID, subject.AssignmentVersion).Scan(&raw)
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				return e
			}
			if e == nil {
				var report teachingskills.VisualReport
				if teachingskills.DecodeVisualJSON(raw, &report) != nil {
					return identity.ErrUnavailable
				}
				visual = &report
			}
		}
		out = gradereview.ReviewReliability(view, visual)
		return nil
	})
	return
}
