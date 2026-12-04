package httpserver

import (
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"log/slog"
	"net/http"
	"strings"
)

func WorkspaceOverviewHandler(logger *slog.Logger, auth materialAuthenticator, store assistant.Store, fallback http.Handler) http.Handler {
	serve := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		if r.Method != "GET" {
			w.Header().Set("Allow", "GET")
			w.WriteHeader(405)
			return
		}
		if r.URL.RawQuery != "" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		bounded, stop := businessRequest(w, r)
		defer stop()
		value := r.Header.Values("Authorization")
		if len(value) != 1 || !strings.HasPrefix(value[0], "Bearer ") {
			writeIdentityError(w, identity.ErrUnauthenticated)
			return
		}
		p, err := auth.Me(bounded.Context(), strings.TrimPrefix(value[0], "Bearer "))
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		result, err := store.Overview(bounded.Context(), p)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		_ = json.NewEncoder(w).Encode(result)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/workspace/overview" {
			serve.ServeHTTP(w, r)
			return
		}
		fallback.ServeHTTP(w, r)
	})
}
