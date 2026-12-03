package httpserver

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"net/http"
)

func (h *assistantHTTP) coursesAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string, before string) (any, error) {
	s := &mysqlstore.Store{DB: h.workspace.Store.DB}
	if len(parts) == 2 && parts[1] == "nodes" {
		if r.Method == "GET" {
			return s.CourseNodes(ctx, p, before)
		}
		if r.Method == "POST" && r.URL.RawQuery == "" {
			var in mysqlstore.CourseNodeEdit
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			return s.SaveCourseNode(ctx, p, "", in)
		}
	}
	if len(parts) == 3 && parts[1] == "nodes" && materials.ValidID(parts[2]) && r.Method == "PUT" && r.URL.RawQuery == "" {
		var in mysqlstore.CourseNodeEdit
		if e := workspaceBody(r, &in); e != nil {
			return nil, e
		}
		return s.SaveCourseNode(ctx, p, parts[2], in)
	}
	if len(parts) == 4 && parts[1] == "nodes" && materials.ValidID(parts[2]) && parts[3] == "delete" && r.Method == "POST" && r.URL.RawQuery == "" {
		var in struct {
			Expected int `json:"expected_version"`
		}
		if e := workspaceBody(r, &in); e != nil {
			return nil, e
		}
		e := s.DeleteCourseNode(ctx, p, parts[2], in.Expected)
		return map[string]bool{"deleted": e == nil}, e
	}
	if len(parts) == 4 && parts[1] == "content" && r.Method == "GET" {
		return s.CourseContents(ctx, p, parts[2], parts[3], before)
	}
	if len(parts) == 4 && parts[1] == "links" && materials.ValidID(parts[3]) && r.URL.RawQuery == "" {
		if r.Method == "GET" {
			return s.CourseLink(ctx, p, parts[2], parts[3], nil)
		}
		if r.Method == "PUT" {
			var in mysqlstore.CourseLinkEdit
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			return s.CourseLink(ctx, p, parts[2], parts[3], &in)
		}
	}
	if len(parts) == 2 && parts[1] == "presets" {
		if r.Method == "GET" {
			return s.ContextPresets(ctx, p, before)
		}
		if r.Method == "POST" && r.URL.RawQuery == "" {
			var in mysqlstore.ContextPresetEdit
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			return s.SaveContextPreset(ctx, p, "", in)
		}
	}
	if len(parts) == 3 && parts[1] == "presets" && materials.ValidID(parts[2]) && r.Method == "PUT" && r.URL.RawQuery == "" {
		var in mysqlstore.ContextPresetEdit
		if e := workspaceBody(r, &in); e != nil {
			return nil, e
		}
		return s.SaveContextPreset(ctx, p, parts[2], in)
	}
	if len(parts) == 4 && parts[1] == "presets" && materials.ValidID(parts[2]) && parts[3] == "delete" && r.Method == "POST" && r.URL.RawQuery == "" {
		var in struct {
			Expected int `json:"expected_version"`
		}
		if e := workspaceBody(r, &in); e != nil {
			return nil, e
		}
		e := s.DeleteContextPreset(ctx, p, parts[2], in.Expected)
		return map[string]bool{"deleted": e == nil}, e
	}
	return nil, identity.ErrNotFound
}
