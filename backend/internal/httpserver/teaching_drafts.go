package httpserver

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

func (h *assistantHTTP) teachingAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string, before string) (any, error) {
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	s := &mysqlstore.Store{DB: h.workspace.Store.DB}
	if len(parts) == 2 && parts[1] == "sources" && r.Method == "GET" {
		return s.TeachingSources(ctx, p, before)
	}
	if len(parts) < 2 || parts[1] != "drafts" {
		return nil, identity.ErrNotFound
	}
	if len(parts) == 2 {
		if r.Method == "GET" {
			return s.TeachingDrafts(ctx, p, before)
		}
		if r.Method == "POST" && r.URL.RawQuery == "" {
			var in mysqlstore.TeachingCreate
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			return s.CreateTeachingDraft(ctx, p, in)
		}
	}
	if len(parts) < 3 || !materials.ValidID(parts[2]) || r.URL.RawQuery != "" {
		return nil, identity.ErrNotFound
	}
	id := parts[2]
	if len(parts) == 3 {
		if r.Method == "GET" {
			return s.TeachingDraft(ctx, p, id)
		}
		if r.Method == "PUT" {
			var wire struct {
				Title    string                     `json:"title"`
				Body     string                     `json:"body"`
				Exercise string                     `json:"exercise"`
				Criteria []teachingskills.Criterion `json:"criteria"`
				Expected int                        `json:"expected_version"`
				Deadline string                     `json:"deadline"`
			}
			if e := workspaceBody(r, &wire); e != nil {
				return nil, e
			}
			in := mysqlstore.TeachingEdit{TeachingContent: mysqlstore.TeachingContent{Title: wire.Title, Body: wire.Body, Exercise: wire.Exercise, Criteria: wire.Criteria}, Expected: wire.Expected, Deadline: wire.Deadline}
			return s.EditTeachingDraft(ctx, p, id, in)
		}
	}
	if len(parts) != 4 || r.Method != "POST" {
		return nil, identity.ErrNotFound
	}
	var in mysqlstore.TeachingAction
	if e := workspaceBody(r, &in); e != nil {
		return nil, e
	}
	switch parts[3] {
	case "convert":
		return s.ConvertTeachingDraft(ctx, p, id, in)
	case "publish":
		return s.PublishTeachingDraft(ctx, p, id, in)
	case "generate":
		// The authenticated principal, never a browser owner ID, selects the model.
		v, started, e := s.BeginTeachingGeneration(ctx, p, id, in)
		if e != nil || !started {
			return v, e
		}
		state := "unknown"
		defer func() {
			if state != "ready" {
				cleanup, stop := context.WithTimeout(context.Background(), 4*time.Second)
				defer stop()
				_ = s.FailTeachingGeneration(cleanup, id, v.Attempt, state)
			}
		}()
		model := h.model
		if model == nil {
			return nil, identity.ErrUnavailable
		}
		call, stop := context.WithTimeout(identity.WithModelPrincipal(ctx, p), 40*time.Second)
		defer stop()
		stream, e := model.Open(call, assistant.Input{Attempt: v.Attempt, Purpose: "teaching-draft", Question: "根据所选资料和教学目标生成待教师审核的教学草稿。", Sources: mysqlstore.TeachingModelSources(v)})
		if e != nil {
			return nil, e
		}
		defer stream.Close()
		var text strings.Builder
		for {
			event, e := stream.Next(call)
			if e != nil {
				return nil, e
			}
			if event.Kind == "token" {
				if text.Len()+len(event.Text) > 120000 {
					return nil, identity.ErrUnavailable
				}
				text.WriteString(event.Text)
				continue
			}
			if event.Kind != "done" {
				return nil, identity.ErrUnavailable
			}
			state = "failed" // Complete transport with invalid content is a failed draft, not an unknown send.
			var content mysqlstore.TeachingContent
			if !utf8.ValidString(text.String()) || strictjson.Decode([]byte(text.String()), &content) != nil || !content.Valid() {
				return nil, identity.ErrUnavailable
			}
			out, e := s.FinishTeachingGeneration(ctx, p, v, content)
			if e == nil {
				state = "ready"
			}
			return out, e
		}
	default:
		return nil, identity.ErrNotFound
	}
}
