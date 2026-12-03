package mysqlstore

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed grading_routes.sql
var gradingRoutesDDL string

func (s *Store) RecordGradingRoute(ctx context.Context, lease assignments.Lease, route assignmentgrading.RouteRecommendation) error {
	raw, e := json.Marshal(route)
	if e != nil {
		return e
	}
	return s.workerTx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		now, e := s.assignmentNow(ctx, tx)
		if e != nil {
			return e
		}
		if e = workerAuthority(ctx, tx, lease, now); e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, "INSERT INTO assignment_grading_routes(task_id,route) VALUES (?,?)", lease.TaskID, string(raw))
		return e
	})
}
func (s *Store) GradingRouteRecord(ctx context.Context, p identity.Principal, id string) (*assignmentgrading.RouteRecommendation, error) {
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	if _, e := s.GetSubmission(ctx, p, id); e != nil {
		return nil, e
	}
	var raw []byte
	e := s.DB.QueryRowContext(ctx, "SELECT r.route FROM assignment_grading_routes r JOIN assignment_grading_jobs j ON j.task_id=r.task_id WHERE j.submission_id=? AND j.class_id=?", id, p.ClassID).Scan(&raw)
	if e == sql.ErrNoRows {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	var out assignmentgrading.RouteRecommendation
	if e = json.Unmarshal(raw, &out); e != nil {
		return nil, e
	}
	if _, e = s.GetSubmission(ctx, p, id); e != nil {
		return nil, e
	}
	return &out, nil
}
