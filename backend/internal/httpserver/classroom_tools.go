package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type conversationOwner interface {
	Owns(context.Context, identity.Principal, string) error
}

type arithmeticChecker interface {
	CheckStep(context.Context, string) (classroommcp.ToolResult, error)
}

func toolConversation(path string) (string, bool) {
	suffix, ok := strings.CutPrefix(path, "/api/v1/conversations/")
	if !ok {
		return "", false
	}
	id, ok := strings.CutSuffix(suffix, "/tools/check-arithmetic-step")
	return id, ok && materials.ValidID(id)
}

func ClassroomToolsHandler(logger *slog.Logger, auth materialAuthenticator, owner conversationOwner,
	tool arithmeticChecker, origin, enabledClass string, fallback http.Handler) http.Handler {
	h := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, _ := toolConversation(r.URL.Path)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		start := time.Now()
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		_ = http.NewResponseController(w).SetWriteDeadline(start.Add(11 * time.Second))
		bounded, stop := businessRequest(w, r.WithContext(ctx))
		defer stop()
		var token string
		if values := r.Header.Values("Authorization"); len(values) == 1 && strings.HasPrefix(values[0], "Bearer ") {
			token = strings.TrimPrefix(values[0], "Bearer ")
		}
		p, err := auth.Me(bounded.Context(), token)
		if err == nil {
			err = materials.Readable(p)
		}
		outcome := "denied"
		var actor, class any
		defer func() {
			logger.Info("classroom tool access", "module", "classroom_mcp", "action", classroommcp.ArithmeticTool,
				"request_id", w.Header().Get("X-Request-ID"), "actor_id", actor, "class_id", class,
				"result", outcome, "duration_ms", time.Since(start).Milliseconds())
		}()
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		actor, class = p.UserID, p.ClassID
		if values := r.Header.Values("Origin"); len(values) > 1 || len(values) == 1 && values[0] != origin {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		if r.URL.RawQuery != "" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		if p.ClassID != enabledClass {
			writeIdentityError(w, identity.ErrNotFound)
			return
		}
		if err = owner.Owns(bounded.Context(), p, id); err != nil {
			writeIdentityError(w, err)
			return
		}
		media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || media != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		raw, err := strictjson.Read(bounded.Body)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		var input struct {
			Question string `json:"question"`
		}
		if strictjson.Decode(raw, &input) != nil || strings.TrimSpace(input.Question) == "" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		answer, err := tool.CheckStep(ctx, input.Question)
		if err != nil {
			outcome = "error"
			switch {
			case errors.Is(err, classroommcp.ErrQuestion):
				outcome = "denied"
				err = identity.ErrInvalid
			case errors.Is(err, context.DeadlineExceeded):
				err = identity.ErrTimeout
			default:
				err = identity.ErrUnavailable
			}
			writeIdentityError(w, err)
			return
		}
		outcome = "ok"
		_ = json.NewEncoder(w).Encode(answer)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := toolConversation(r.URL.Path); !ok {
			fallback.ServeHTTP(w, r)
			return
		}
		h.ServeHTTP(w, r)
	})
}
