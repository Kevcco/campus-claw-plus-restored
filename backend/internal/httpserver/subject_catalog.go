package httpserver

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

func subjectPage(raw string) (string, int, error) {
	if raw == "" {
		return "", 0, nil
	}
	fields, err := url.ParseQuery(raw)
	subject, pages := fields["subject"], fields["page"]
	if err != nil || len(fields) != 2 || len(subject) != 1 || len(pages) != 1 || !assistant.ValidSubject(subject[0]) {
		return "", 0, identity.ErrInvalid
	}
	page, err := strconv.ParseInt(pages[0], 10, 32)
	if err != nil || page < 1 || strconv.FormatInt(page, 10) != pages[0] {
		return "", 0, identity.ErrInvalid
	}
	return subject[0], int(page), nil
}

func (ws Workspace) subjectCatalogAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string) (any, error) {
	if ws.SubjectCatalog == nil {
		return nil, identity.ErrNotFound
	}
	if r.Method == http.MethodGet && len(parts) == 2 && (parts[1] == "materials" || parts[1] == "assignments") {
		subject, page, err := subjectPage(r.URL.RawQuery)
		if err != nil {
			return nil, err
		}
		return ws.SubjectCatalog.SubjectCatalog(ctx, p, parts[1], subject, page)
	}
	if r.Method != http.MethodPut || len(parts) != 4 || parts[1] != "materials" ||
		(parts[2] != "text" && parts[2] != "document") || !materials.ValidID(parts[3]) {
		return nil, identity.ErrNotFound
	}
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	var input struct {
		Previous *string `json:"previous"`
		Subject  *string `json:"subject"`
	}
	if r.URL.RawQuery != "" || workspaceBody(r, &input) != nil || input.Previous == nil || input.Subject == nil ||
		!assistant.ValidSubject(*input.Previous) || !assistant.ValidSubject(*input.Subject) {
		return nil, identity.ErrInvalid
	}
	err := ws.SubjectCatalog.SetMaterialSubject(ctx, p, parts[2], parts[3], *input.Previous, *input.Subject)
	return assistant.SubjectLabel{Subject: *input.Subject}, err
}
