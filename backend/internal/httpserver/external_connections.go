package httpserver

import (
	"context"
	"mime"
	"net/http"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func workspaceBody(r *http.Request, out any) error {
	media, _, e := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if e != nil || media != "application/json" {
		return identity.ErrInvalid
	}
	raw, e := strictjson.Read(r.Body)
	if e != nil || strictjson.Decode(raw, out) != nil {
		return identity.ErrInvalid
	}
	return nil
}
func (ws Workspace) connectionsAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string) (any, error) {
	if ws.Vault == nil {
		return nil, identity.ErrUnavailable
	}
	if len(parts) == 1 {
		if r.Method == "GET" {
			return ws.Store.Connections(ctx, p)
		}
		if r.Method == "PUT" {
			var in assistant.ExternalConnectionInput
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			return ws.Store.SaveConnection(ctx, p, in, ws.Vault)
		}
	}
	if len(parts) != 3 || r.Method != "POST" {
		return nil, identity.ErrNotFound
	}
	var in struct {
		Version  int      `json:"version"`
		Selected []string `json:"selected"`
		Enabled  bool     `json:"enabled"`
	}
	if e := workspaceBody(r, &in); e != nil {
		return nil, e
	}
	old, credential, e := ws.Store.Connection(ctx, p, parts[1], ws.Vault)
	if e != nil {
		return nil, e
	}
	if old.Version != in.Version {
		return nil, identity.ErrConflict
	}
	switch parts[2] {
	case "test":
		testCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
		defer cancel()
		_, catalogue, digest, testError := externalmcp.Connect(testCtx, old.Endpoint, credential)
		e = ws.Store.ConnectionTestResult(ctx, p, old, catalogue, digest, testError)
	case "select", "delete":
		e = ws.Store.SelectConnectionTools(ctx, p, old, in.Selected, in.Enabled, parts[2] == "delete")
	default:
		return nil, identity.ErrNotFound
	}
	if e != nil {
		return nil, e
	}
	if parts[2] == "delete" {
		return map[string]bool{"deleted": true}, nil
	}
	out, _, e := ws.Store.Connection(ctx, p, parts[1], ws.Vault)
	return out, e
}
