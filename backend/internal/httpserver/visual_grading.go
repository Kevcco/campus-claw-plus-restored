package httpserver

import (
	"context"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
	"log/slog"
	"net/http"
	"strings"
)

type visualRepository interface {
	VisualSettings(context.Context, identity.Principal, string, string, uint64) (mysqlstore.VisualSettings, error)
	ReadVisualReport(context.Context, identity.Principal, string) (*teachingskills.VisualReport, error)
}

func VisualGradingHandler(logger *slog.Logger, auth materialAuthenticator, store visualRepository, origin string, fallback http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		if len(parts) != 5 || parts[0] != "api" || parts[1] != "v1" || !(parts[2] == "assignments" && parts[4] == "visual-grading" || parts[2] == "submissions" && (parts[4] == "visual-report" || parts[4] == "grading-reliability")) {
			fallback.ServeHTTP(w, r)
			return
		}
		Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			bounded, cancel := businessRequest(w, r)
			defer cancel()
			ctx := bounded.Context()
			token := ""
			if values := r.Header.Values("Authorization"); len(values) == 1 && strings.HasPrefix(values[0], "Bearer ") {
				token = strings.TrimPrefix(values[0], "Bearer ")
			}
			p, err := auth.Me(ctx, token)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			origins := r.Header.Values("Origin")
			if p.Role != "teacher" || len(origins) > 1 || len(origins) == 1 && origins[0] != origin {
				writeIdentityError(w, identity.ErrForbidden)
				return
			}
			if r.URL.RawQuery != "" {
				writeIdentityError(w, identity.ErrInvalid)
				return
			}
			if parts[4] == "grading-reliability" {
				if r.Method != "GET" {
					w.WriteHeader(405)
					return
				}
				repository, ok := store.(interface {
					GradingReliability(context.Context, identity.Principal, string) (gradereview.Reliability, error)
				})
				if !ok {
					writeIdentityError(w, identity.ErrUnavailable)
					return
				}
				report, e := repository.GradingReliability(ctx, p, parts[3])
				if e != nil {
					writeIdentityError(w, e)
					return
				}
				_ = json.NewEncoder(w).Encode(report)
				return
			}
			if parts[4] == "visual-report" {
				if r.Method != "GET" {
					w.WriteHeader(405)
					return
				}
				report, err := store.ReadVisualReport(ctx, p, parts[3])
				if err != nil {
					writeIdentityError(w, err)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"report": report})
				return
			}
			mode := ""
			var expected uint64
			if r.Method == "PUT" {
				var in struct {
					Mode     string `json:"mode"`
					Expected uint64 `json:"expected_version"`
				}
				raw, err := strictjson.Read(bounded.Body)
				if r.Header.Get("Content-Type") != "application/json" || err != nil || strictjson.Decode(raw, &in) != nil || in.Mode == "" {
					writeIdentityError(w, identity.ErrInvalid)
					return
				}
				mode, expected = in.Mode, in.Expected
			} else if r.Method != "GET" {
				w.WriteHeader(405)
				return
			}
			result, err := store.VisualSettings(ctx, p, parts[3], mode, expected)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			_ = json.NewEncoder(w).Encode(result)
		})).ServeHTTP(w, r)
	})
}
