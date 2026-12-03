package httpserver

import (
	"context"
	"encoding/json"
	"log/slog"
	"mime"
	"net/http"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type rubricWriter interface {
	CreateAssignmentRubric(context.Context, identity.Principal, string, assignmentgrading.RubricInput) error
	ReadAssignmentRubric(context.Context, identity.Principal, string) (assignmentgrading.RubricView, error)
	UpdateAssignmentRubric(context.Context, identity.Principal, string, assignmentgrading.RubricInput, uint64) (assignmentgrading.RubricView, error)
}

func rubricAssignment(path string) (string, bool) {
	id, ok := strings.CutPrefix(path, "/api/v1/assignments/")
	if !ok {
		return "", false
	}
	id, ok = strings.CutSuffix(id, "/rubric")
	return id, ok && !strings.Contains(id, "/")
}

func AssignmentGradingHandler(logger *slog.Logger, auth materialAuthenticator, store rubricWriter, origin string, fallback http.Handler) http.Handler {
	handler := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if r.Method != http.MethodPost && r.Method != http.MethodGet && r.Method != http.MethodPut {
			w.Header().Set("Allow", "GET, POST, PUT")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		bounded, cancel := businessRequest(w, r)
		defer cancel()
		ctx := bounded.Context()
		var token string
		if headers := r.Header.Values("Authorization"); len(headers) == 1 && strings.HasPrefix(headers[0], "Bearer ") {
			token = strings.TrimPrefix(headers[0], "Bearer ")
		}
		p, err := auth.Me(ctx, token)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		if headers := r.Header.Values("Origin"); p.Role != "teacher" || len(headers) > 1 || len(headers) == 1 && headers[0] != origin {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		if r.URL.RawQuery != "" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		if r.Method == http.MethodGet {
			id, _ := rubricAssignment(r.URL.Path)
			out, err := store.ReadAssignmentRubric(ctx, p, id)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			_ = json.NewEncoder(w).Encode(out)
			return
		}
		media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || media != "application/json" || len(r.Header.Values("Content-Type")) != 1 || r.URL.RawQuery != "" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		raw, err := strictjson.Read(bounded.Body)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		if r.Method == http.MethodPut {
			input, expected, err := assignmentgrading.ParseRubricUpdate(raw)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			id, _ := rubricAssignment(r.URL.Path)
			out, err := store.UpdateAssignmentRubric(ctx, p, id, input, expected)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			_ = json.NewEncoder(w).Encode(out)
			return
		}
		input, err := assignmentgrading.ParseRubric(raw)
		if err == nil {
			id, _ := rubricAssignment(r.URL.Path)
			err = store.CreateAssignmentRubric(ctx, p, id, input)
		}
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]uint64{"assignment_version": input.AssignmentVersion, "rubric_version": 1})
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := rubricAssignment(r.URL.Path); !ok {
			fallback.ServeHTTP(w, r)
			return
		}
		handler.ServeHTTP(w, r)
	})
}
