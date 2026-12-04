package httpserver

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

func (ws Workspace) personalMaterialsAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string, before string) (any, error) {
	switch {
	case len(parts) == 1 && r.Method == http.MethodGet:
		return ws.Store.PersonalMaterials(ctx, p, before)
	case len(parts) == 2 && r.Method == http.MethodGet && materials.ValidID(parts[1]) && r.URL.RawQuery == "":
		return ws.Store.PersonalMaterial(ctx, p, parts[1])
	case len(parts) == 1 && r.Method == http.MethodPost:
		name, data, err := readWorkspaceFile(r)
		if err != nil {
			return nil, err
		}
		ext := strings.ToLower(filepath.Ext(name))
		if (ext != ".txt" && ext != ".md") || !utf8.Valid(data) {
			return nil, identity.ErrInvalid
		}
		body, err := attachmentText(data)
		if err != nil || strings.TrimSpace(body) == "" || utf8.RuneCountInString(body) > 100000 {
			return nil, identity.ErrInvalid
		}
		return ws.Store.SavePersonalMaterial(ctx, p, name, body)
	default:
		return nil, identity.ErrNotFound
	}
}
