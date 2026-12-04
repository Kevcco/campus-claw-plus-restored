package httpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type SemanticManagement interface {
	RebuildSemanticIndex(context.Context, identity.Principal, string, semantic.RebuildInput) ([]byte, error)
	GetSemanticIndexStatus(context.Context, identity.Principal, string) (semantic.IndexStatus, error)
}

func semanticRoute(path string) (kind, method string) {
	switch path {
	case "/api/v1/document-index":
		return "status", "GET"
	case "/api/v1/document-index/rebuilds":
		return "rebuild", "POST"
	case "/api/v1/document-search":
		return "search", "GET"
	}
	return
}

func semanticRequest(w http.ResponseWriter, r *http.Request) (*http.Request, context.CancelFunc) {
	ctx, cancel := context.WithTimeout(r.Context(), semantic.SearchTimeout)
	deadline, _ := ctx.Deadline()
	// Leave socket delivery time for the already bounded search response.
	// Application and proxy budgets stay 11s; ordinary routes keep global10s.
	_ = http.NewResponseController(w).SetWriteDeadline(deadline.Add(time.Second))
	// Longer model waiting does not extend the original request-body drain cap.
	readDeadline := time.Now().Add(2 * time.Second)
	if deadline.Before(readDeadline) {
		readDeadline = deadline
	}
	if r.Body == nil || r.Body == http.NoBody {
		readDeadline = time.Time{}
	}
	_ = http.NewResponseController(w).SetReadDeadline(readDeadline)
	return r.WithContext(ctx), cancel
}

// Read the nullable retry explicitly after strict duplicate/Unicode validation.
// A normal bool decoder alone would treat JSON null as false or omit fields.
func semanticRebuildInput(r *http.Request) (semantic.RebuildInput, error) {
	if len(r.Header.Values("Content-Type")) != 1 {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 65537))
	if err != nil {
		return semantic.RebuildInput{}, requestReadError(r.Context(), err)
	}
	if len(raw) > 65536 {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	var closed json.RawMessage
	if strictjson.Decode(raw, &closed) != nil {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(closed, &fields) != nil || len(fields) != 2 || fields["force"] == nil || fields["retry_job_id"] == nil {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	force := bytes.TrimSpace(fields["force"])
	if !bytes.Equal(force, []byte("true")) && !bytes.Equal(force, []byte("false")) {
		return semantic.RebuildInput{}, identity.ErrInvalid
	}
	input := semantic.RebuildInput{Force: bytes.Equal(force, []byte("true"))}
	if !bytes.Equal(bytes.TrimSpace(fields["retry_job_id"]), []byte("null")) {
		var id string
		if json.Unmarshal(fields["retry_job_id"], &id) != nil {
			return input, identity.ErrInvalid
		}
		input.RetryJobID = &id
	}
	if !semantic.ValidRebuild(input) {
		return input, identity.ErrInvalid
	}
	return input, nil
}

// SemanticHandler is an explicit prepared9 boundary. Default server assembly
// keeps the existing keyword handler until atomic C2 runtime activation.
func SemanticHandler(logger *slog.Logger, auth materialAuthenticator, search *semantic.SearchService, repo SemanticManagement, origin string, limiter *materials.Limiter, fallback http.Handler) http.Handler {
	handler := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		kind, method := semanticRoute(r.URL.Path)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		var cancel context.CancelFunc
		if kind == "search" {
			r, cancel = semanticRequest(w, r)
		} else {
			r, cancel = businessRequest(w, r)
		}
		defer cancel()
		if r.Method != method {
			w.Header().Set("Allow", method)
			w.WriteHeader(405)
			return
		}
		fail := func(err error) {
			var rate *semantic.RateError
			switch {
			case errors.As(err, &rate):
				w.Header().Set("Retry-After", strconv.Itoa(max(1, rate.Seconds)))
				writeIdentityCode(w, 429, "RATE_LIMITED", "请稍后重试")
			case errors.Is(err, semantic.ErrIdempotencyConflict):
				writeIdentityCode(w, 409, "IDEMPOTENCY_CONFLICT", "请求内容与已受理记录不一致")
			case errors.Is(err, context.DeadlineExceeded) || r.Context().Err() != nil:
				writeIdentityError(w, identity.ErrTimeout)
			default:
				writeIdentityError(w, err)
			}
		}
		token := ""
		if headers := r.Header.Values("Authorization"); len(headers) == 1 && strings.HasPrefix(headers[0], "Bearer ") {
			token = strings.TrimPrefix(headers[0], "Bearer ")
		}
		p, err := auth.Me(r.Context(), token)
		if err != nil {
			fail(err)
			return
		}
		if err = materials.Readable(p); err != nil {
			fail(err)
			return
		}
		if kind != "search" {
			if err = materials.Writable(p); err != nil {
				fail(err)
				return
			}
		}
		if kind == "rebuild" {
			origins := r.Header.Values("Origin")
			if len(origins) > 1 || len(origins) == 1 && origins[0] != origin {
				fail(identity.ErrForbidden)
				return
			}
			if _, err = queryValues(r); err != nil {
				fail(err)
				return
			}
			keys := r.Header.Values("Idempotency-Key")
			if len(keys) != 1 || !materials.ValidKey(keys[0]) {
				fail(identity.ErrInvalid)
				return
			}
			input, e := semanticRebuildInput(r)
			if e != nil {
				fail(e)
				return
			}
			if allowed, retry := limiter.Allow(p.UserID); !allowed {
				fail(&semantic.RateError{Seconds: retry})
				return
			}
			raw, e := repo.RebuildSemanticIndex(r.Context(), p, keys[0], input)
			if e != nil {
				fail(e)
				return
			}
			var accepted semantic.Accepted
			if json.Unmarshal(raw, &accepted) != nil || !semantic.ValidAccepted(raw, accepted.JobID) {
				fail(identity.ErrUnavailable)
				return
			}
			w.Header().Set("Location", accepted.StatusURL)
			w.WriteHeader(202)
			_, _ = w.Write(raw)
			return
		}
		if err = emptyMaterialBody(r); err != nil {
			fail(err)
			return
		}
		if kind == "search" {
			// Once the complete empty body is verified, a background keep-alive
			// read must not cancel the longer model response context at two seconds.
			_ = http.NewResponseController(w).SetReadDeadline(time.Time{})
		}
		if kind == "status" {
			query, e := queryValues(r, "job_id")
			if e != nil {
				fail(e)
				return
			}
			id := query.Get("job_id")
			if id != "" && !materials.ValidID(id) {
				fail(identity.ErrInvalid)
				return
			}
			out, e := repo.GetSemanticIndexStatus(r.Context(), p, id)
			if e != nil {
				fail(e)
				return
			}
			json.NewEncoder(w).Encode(out)
			return
		}
		query, e := queryValues(r, "q", "mode", "top_k")
		if e != nil {
			fail(e)
			return
		}
		q := strings.TrimSpace(query.Get("q"))
		mode := semantic.Mode(query.Get("mode"))
		top, e := integerQuery(query, "top_k", 4, 10)
		if e != nil || !materials.Text(q, 1, 2000) || mode != semantic.VectorMode && mode != semantic.HybridMode {
			fail(identity.ErrInvalid)
			return
		}
		var observation semantic.SearchObservation
		defer func() { logSemanticObservation(logger, w, mode, observation) }()
		out, e := search.SearchObserved(r.Context(), p, q, mode, top, func(value semantic.SearchObservation) { observation = value })
		if e != nil {
			fail(e)
			return
		}
		json.NewEncoder(w).Encode(out)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		kind, _ := semanticRoute(r.URL.Path)
		if kind == "" {
			fallback.ServeHTTP(w, r)
			return
		}
		if kind == "search" {
			// Preserve the old keyword/default contract, including its5s
			// deadline, input framing, ordering and unchanged response shape.
			values := r.URL.Query()
			modes := values["mode"]
			if len(modes) == 0 || len(modes) == 1 && modes[0] == "keyword" {
				fallback.ServeHTTP(w, r)
				return
			}
		}
		handler.ServeHTTP(w, r)
	})
}
