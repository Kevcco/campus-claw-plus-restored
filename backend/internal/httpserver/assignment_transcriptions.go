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

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func AssignmentTranscriptionsHandler(logger *slog.Logger, auth materialAuthenticator, repo *mysqlstore.Store, ws *Workspace, origin string, fallback http.Handler) http.Handler {
	match := func(path string) string {
		parts := strings.Split(path, "/")
		if len(parts) == 6 && parts[1] == "api" && parts[2] == "v1" && parts[3] == "assignment-files" && parts[5] == "transcription" {
			return parts[4]
		}
		return ""
	}
	business := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != "GET" && r.Method != "POST" && r.Method != "PUT" {
			w.Header().Set("Allow", "GET, POST, PUT")
			w.WriteHeader(405)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 75*time.Second)
		defer cancel()
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(76 * time.Second))
		fail := func(e error) { writeIdentityError(w, e) }
		headers := r.Header.Values("Authorization")
		access := ""
		if len(headers) == 1 && strings.HasPrefix(headers[0], "Bearer ") {
			access = strings.TrimPrefix(headers[0], "Bearer ")
		}
		p, e := auth.Me(ctx, access)
		if e != nil {
			fail(e)
			return
		}
		if e = assignments.Readable(p); e != nil {
			fail(e)
			return
		}
		id := match(r.URL.Path)
		action := "read"
		var version uint64
		var text string
		if r.Method != "GET" {
			if e = assignments.Action(p, "student"); e != nil {
				fail(e)
				return
			}
			origins := r.Header.Values("Origin")
			if len(origins) > 1 || (len(origins) == 1 && origins[0] != origin) {
				fail(identity.ErrForbidden)
				return
			}
			media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil || media != "application/json" {
				fail(identity.ErrInvalid)
				return
			}
			raw, err := strictjson.Read(r.Body)
			if err != nil {
				fail(err)
				return
			}
			if r.Method == "POST" {
				var in struct{}
				if strictjson.Decode(raw, &in) != nil {
					fail(identity.ErrInvalid)
					return
				}
				action = "start"
			} else {
				var in struct {
					Version uint64  `json:"version"`
					Text    *string `json:"text"`
				}
				if strictjson.Decode(raw, &in) != nil || in.Version == 0 || in.Text == nil {
					fail(identity.ErrInvalid)
					return
				}
				action = "edit"
				version = in.Version
				text = *in.Text
			}
		}
		result, claimed, e := repo.FileTranscription(ctx, p, id, action, version, text)
		if e != nil {
			fail(e)
			return
		}
		if claimed {
			state, body, reason := "failed", "", "unavailable"
			// Cancellation is propagated to the model. Completion bookkeeping receives
			// its own short deadline so a disconnected browser cannot erase the attempt.
			work := func() error {
				if ws.Transcriber == nil || ws.VisualRender == nil {
					return identity.ErrUnavailable
				}
				file, err := repo.AssignmentFile(ctx, p, id, false)
				if err != nil {
					return err
				}
				pages, err := ws.VisualRender(ctx, id, file.Data)
				if err != nil {
					reason = "image_unreadable"
					return err
				}
				check, _, err := repo.FileTranscription(ctx, p, id, "authorize", 0, "")
				if err != nil {
					return err
				}
				if check.Attempt != result.Attempt {
					return identity.ErrConflict
				}
				modelCtx, stop := context.WithTimeout(ctx, 60*time.Second)
				defer stop()
				value, readable, err := assignments.Transcribe(identity.WithModelPrincipal(modelCtx,p), ws.Transcriber, result.Attempt, pages)
				if err != nil {
					return err
				}
				if readable {
					state = "succeeded"
					body = value
					reason = ""
				} else {
					state = "unreadable"
					reason = "image_unreadable"
				}
				return nil
			}
			err := work()
			if errors.Is(err, context.DeadlineExceeded) {
				reason = "timeout"
			}
			if errors.Is(err, context.Canceled) {
				reason = "interrupted"
			}
			finishCtx, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			e = repo.FinishFileTranscription(finishCtx, p, id, result.Attempt, state, body, reason)
			stop()
			if e != nil {
				fail(e)
				return
			}
			result, _, e = repo.FileTranscription(ctx, p, id, "read", 0, "")
			if e != nil {
				fail(e)
				return
			}
		}
		_ = json.NewEncoder(w).Encode(result)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if match(r.URL.Path) != "" {
			business.ServeHTTP(w, r)
		} else {
			fallback.ServeHTTP(w, r)
		}
	})
}
