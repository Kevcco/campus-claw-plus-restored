package publicaudit

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// The first component names the audited object. No free-text path or query
// value is accepted. Collections and searches have a null object ID.
var actions = map[string]string{
	"POST auth/login": "identity.login", "GET auth/csrf": "identity.csrf", "POST auth/refresh": "identity.refresh", "GET me": "identity.read", "POST auth/logout": "identity.logout", "POST auth/switch-class": "identity.switch_class",
	"GET materials": "material.list", "GET materials/#": "material.read", "GET materials/#/download": "material.download", "POST materials": "material.create", "POST materials/#/retry-index": "material.retry_index", "GET search": "material.search",
	"POST assignments": "assignment.create", "GET assignments": "assignment.list", "GET assignments/#": "assignment.read", "POST assignments/#/submissions": "assignment.submit", "GET assignments/#/submissions": "assignment.list_submissions", "GET submissions/#": "submission.read", "GET tasks/#": "task.read", "POST tasks/#/retry": "task.retry", "POST tasks/#/cancel": "task.cancel",
	"POST documents": "document.create", "GET documents": "document.list", "GET documents/#": "document.read", "GET documents/#/download": "document.download", "POST documents/#/retry": "document.retry", "GET document-search": "document.search", "GET documents/#/ocr": "document.ocr", "GET documents/#/ocr-source": "document.ocr_source", "GET documents/#/ocr-revisions/#": "document.ocr_revision", "POST documents/#/ocr-reviews": "document.ocr_review", "POST documents/#/ocr-jobs": "document.ocr_enqueue", "POST documents/#/ocr-retry": "document.ocr_retry", "GET ocr-search": "document.ocr_search", "GET document-index": "index.read", "POST document-index/rebuilds": "index.rebuild", "GET audits": "audit.list",
}

var classroomGradeActions = map[string]string{
	"POST assignments/#/rubric":                                    "assignment.rubric_create",
	"GET submissions/#/grade":                                      "grade.read",
	"PUT submissions/#/grade":                                      "grade.save",
	"POST submissions/#/grade/publish":                             "grade.publish",
	"GET submissions/#/grade/publications/#/mistakes/#/correction": "correction.read",
	"PUT submissions/#/grade/publications/#/mistakes/#/correction": "correction.save",
}

func describe(method, path string, classroom bool) (action, id string) {
	suffix, ok := strings.CutPrefix(path, "/api/v1/")
	if !ok {
		return "", ""
	}
	parts := strings.Split(suffix, "/")
	for i, part := range parts {
		if part == "#" {
			return "", ""
		}
		bits := 64 // Subsequent parameters can be unsigned publication versions.
		if id == "" {
			bits = 63
		}
		n, err := strconv.ParseUint(part, 10, bits)
		if err == nil && n > 0 && strconv.FormatUint(n, 10) == part {
			if id == "" {
				id = part
			}
			parts[i] = "#"
		}
	}
	key := method + " " + strings.Join(parts, "/")
	if classroom {
		if action = classroomGradeActions[key]; action != "" {
			return action, id
		}
	}
	return actions[key], id
}

type scopeKey struct{}
type scope struct {
	store              *Store
	event              Event
	started            time.Time
	mutation, recorded bool
}

func state(ctx context.Context) *scope { s, _ := ctx.Value(scopeKey{}).(*scope); return s }
func BindID(ctx context.Context, id string) {
	if s := state(ctx); s != nil {
		s.event.RequestID = id
	}
}
func BindActor(ctx context.Context, user, class string) {
	if s := state(ctx); s != nil {
		s.event.Actor = user
		s.event.Class = class
	}
}

// RecordWrite belongs inside the transaction that changes business state.
// Callers bypass it for background work without a public request context.
func RecordWrite(ctx context.Context, tx *sql.Tx) error {
	s := state(ctx)
	// A multi-stage operation such as TXT upload indexes only after its first
	// transaction has durably committed the audit for this same request.
	if s == nil || !s.mutation || s.recorded {
		return nil
	}
	if s.event.RequestID == "" || s.event.Actor == "" || s.event.Class == "" {
		return errors.New("missing trusted audit context")
	}
	e := s.event
	e.Result = "ok"
	e.Duration = time.Since(s.started).Milliseconds()
	deadline, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	if _, err := tx.ExecContext(deadline, insertEvent, e.args()...); err != nil {
		return err
	}
	s.recorded = true
	return nil
}

func (s *Store) Wrap(next http.Handler, classroom bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		action, id := describe(r.Method, r.URL.Path, classroom)
		if action == "" {
			next.ServeHTTP(w, r)
			return
		}
		object, _, _ := strings.Cut(action, ".")
		start := time.Now()
		q := &scope{store: s, event: Event{Action: action, Object: object, ObjectID: id, Created: start.UTC().Truncate(time.Millisecond)}, started: start, mutation: r.Method == http.MethodPost || r.Method == http.MethodPut}
		ctx := context.WithValue(r.Context(), scopeKey{}, q)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// Serve performs the audit decision before Observe records the final HTTP status.
func Serve(next http.Handler, w http.ResponseWriter, r *http.Request) {
	q := state(r.Context())
	if q == nil {
		next.ServeHTTP(w, r)
		return
	}
	out := &auditWriter{ResponseWriter: w, ctx: r.Context(), scope: q, store: q.store}
	next.ServeHTTP(out, r)
	if !out.sent {
		out.WriteHeader(http.StatusOK)
	}
}

type auditWriter struct {
	http.ResponseWriter
	ctx           context.Context
	scope         *scope
	store         *Store
	sent, blocked bool
}

func (w *auditWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *auditWriter) WriteHeader(code int) {
	if w.sent {
		return
	}
	w.sent = true
	s := w.scope
	e := s.event
	e.Duration = time.Since(s.started).Milliseconds()
	success := code >= 200 && code < 300
	if success && s.mutation && s.recorded {
		w.ResponseWriter.WriteHeader(code)
		return
	}
	e.Result = "ok"
	if !success {
		e.Result = "error"
		e.ObjectID = ""
		if code == 401 || code == 403 || code == 404 {
			e.Result = "denied"
		}
	}
	// A denied response never releases business data. Preserve its status even
	// when both stores are unavailable.
	if e.RequestID != "" && (!success || e.Actor != "" && e.Class != "") {
		if w.store.Complete(w.ctx, e, !s.mutation || !success) || !success {
			w.ResponseWriter.WriteHeader(code)
			return
		}
	}
	w.blocked = true
	for _, k := range []string{"Content-Disposition", "Content-Length", "ETag", "Set-Cookie"} {
		w.Header().Del(k)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.ResponseWriter.WriteHeader(503)
	_ = json.NewEncoder(w.ResponseWriter).Encode(map[string]any{"request_id": e.RequestID, "error": map[string]any{"code": "DEPENDENCY_UNAVAILABLE", "message": "服务暂不可用", "fields": []string{}, "details": nil}})
}
func (w *auditWriter) Write(b []byte) (int, error) {
	if !w.sent {
		w.WriteHeader(200)
	}
	if w.blocked {
		return len(b), nil
	}
	return w.ResponseWriter.Write(b)
}
