package httpserver

import (
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
)

func ClassroomJourneysHandler(logger *slog.Logger, auth materialAuthenticator, store assistant.Store, fallback http.Handler) http.Handler {
	serve := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		if r.Method != "GET" {
			w.Header().Set("Allow", "GET")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		bounded, stop := businessRequest(w, r)
		defer stop()
		values := r.Header.Values("Authorization")
		if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
			writeIdentityError(w, identity.ErrUnauthenticated)
			return
		}
		p, err := auth.Me(bounded.Context(), strings.TrimPrefix(values[0], "Bearer "))
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		q, err := url.ParseQuery(r.URL.RawQuery)
		if err != nil {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		var result any
		if r.URL.Path == "/api/v1/classroom/context" {
			if r.URL.RawQuery != "" {
				writeIdentityError(w, identity.ErrInvalid)
				return
			}
			result, err = store.DisplayContext(bounded.Context(), p)
		} else if r.URL.Path == "/api/v1/classroom/activity" {
			var f assistant.ActivityFilter
			f, err = assistant.ParseActivityFilter(q)
			if err == nil {
				result, err = store.TeachingActivity(bounded.Context(), p, f)
			}
		} else {
			progress := r.URL.Path == "/api/v1/classroom/progress"
			var f assistant.ReviewFilter
			f, err = assistant.ParseReviewFilter(q, progress)
			if err == nil {
				if progress {
					result, err = store.ProgressList(bounded.Context(), p, f)
				} else {
					result, err = store.ReviewList(bounded.Context(), p, f)
				}
			}
		}
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		_ = json.NewEncoder(w).Encode(result)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/classroom/context", "/api/v1/classroom/review", "/api/v1/classroom/progress", "/api/v1/classroom/activity":
			serve.ServeHTTP(w, r)
		default:
			fallback.ServeHTTP(w, r)
		}
	})
}
