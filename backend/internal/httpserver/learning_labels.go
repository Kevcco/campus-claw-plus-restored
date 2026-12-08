package httpserver

import (
	"context"
	"net/http"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

func (ws Workspace) assignmentLabelsAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string) (any, error) {
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	if len(parts) < 2 || !materials.ValidID(parts[1]) {
		return nil, identity.ErrNotFound
	}
	var rubric, criterion string
	if len(parts) > 2 {
		if len(parts) != 4 && len(parts) != 5 || parts[2] != "rubrics" || !materials.ValidID(parts[3]) {
			return nil, identity.ErrNotFound
		}
		rubric = parts[3]
		if len(parts) == 5 {
			criterion = parts[4]
			if !materials.ValidID(criterion) {
				return nil, identity.ErrNotFound
			}
		}
	}
	var change *assistant.LabelChange
	switch {
	case r.Method == http.MethodGet && criterion == "":
	case r.Method == http.MethodPut && rubric == "":
		var data struct {
			Previous *string `json:"previous"`
			Subject  *string `json:"subject"`
		}
		if workspaceBody(r, &data) != nil || data.Previous == nil || data.Subject == nil {
			return nil, identity.ErrInvalid
		}
		change = &assistant.LabelChange{Previous: *data.Previous, Value: *data.Subject}
	case r.Method == http.MethodPut && criterion != "":
		var data struct {
			Previous *string `json:"previous"`
			Topic    *string `json:"topic"`
		}
		if workspaceBody(r, &data) != nil || data.Previous == nil || data.Topic == nil {
			return nil, identity.ErrInvalid
		}
		change = &assistant.LabelChange{Previous: *data.Previous, Value: *data.Topic}
	default:
		return nil, identity.ErrNotFound
	}
	return ws.Store.AssignmentLabels(ctx, p, parts[1], rubric, criterion, change)
}
