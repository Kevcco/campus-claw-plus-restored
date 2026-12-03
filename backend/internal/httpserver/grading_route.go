package httpserver

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func (ws *Workspace) gradingRoute(ctx context.Context, p identity.Principal, repo *mysqlstore.Store, id string) (any, error) {
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	submission, e := repo.GetSubmission(ctx, p, id)
	if e != nil {
		return nil, e
	}
	files, e := repo.AssignmentFiles(ctx, p, id, true)
	if e != nil {
		return nil, e
	}
	for i, f := range files {
		files[i], e = repo.AssignmentFile(ctx, p, f.ID, false)
		if e != nil {
			return nil, e
		}
	}
	recommendation := assignmentgrading.RecommendRoute(ctx, submission.Answer, files, ws.VisualRender)
	// Revalidate after native parsing. Recommendations are authorized just like originals.
	if _, e = repo.GetSubmission(ctx, p, id); e != nil {
		return nil, e
	}
	return struct {
		assignmentgrading.RouteRecommendation
		AssignmentID string `json:"assignment_id"`
	}{recommendation, submission.AssignmentID}, nil
}
