package httpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/observability"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

type semanticAuthFixture struct {
	role  string
	check func(context.Context)
}

func (a semanticAuthFixture) Me(ctx context.Context, token string) (identity.Principal, error) {
	if a.check != nil {
		a.check(ctx)
	}
	if ctx.Err() != nil {
		return identity.Principal{}, ctx.Err()
	}
	if token != "trusted" {
		return identity.Principal{}, identity.ErrUnauthenticated
	}
	return identity.Principal{UserID: "1", ClassID: "1", SessionID: "trusted-session", Role: a.role}, nil
}

type semanticHTTPRepoFixture struct {
	admitted, loaded, verified, writes, statuses int
	fail                                         error
	index                                        semantic.Index
	input                                        semantic.RebuildInput
}

func (r *semanticHTTPRepoFixture) AdmitSemanticQuery(context.Context, identity.Principal) error {
	r.admitted++
	return r.fail
}
func (r *semanticHTTPRepoFixture) LoadSemanticIndex(context.Context, identity.Principal) (semantic.Index, error) {
	r.loaded++
	return r.index, nil
}
func (r *semanticHTTPRepoFixture) VerifySemanticIndex(_ context.Context, _ identity.Principal, _ semantic.Index, keys []string) ([]semantic.Citation, error) {
	r.verified++
	out := []semantic.Citation{}
	for _, key := range keys {
		for _, s := range r.index.Snapshot.Sources {
			if s.Key == key {
				out = append(out, s.Citation)
			}
		}
	}
	return out, nil
}
func (r *semanticHTTPRepoFixture) RebuildSemanticIndex(_ context.Context, _ identity.Principal, _ string, input semantic.RebuildInput) ([]byte, error) {
	r.writes++
	r.input = input
	return semantic.AcceptedBytes("1")
}
func (r *semanticHTTPRepoFixture) GetSemanticIndexStatus(_ context.Context, _ identity.Principal, id string) (semantic.IndexStatus, error) {
	r.statuses++
	if id != "" && id != "1" {
		return semantic.IndexStatus{}, identity.ErrNotFound
	}
	return semantic.IndexStatus{State: "empty", ProfileID: semantic.ProfileID}, nil
}

type semanticHTTPModel struct {
	calls int
	fail  error
}

func (m *semanticHTTPModel) Embed(_ context.Context, in semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	m.calls++
	if m.fail != nil {
		return semantic.EmbeddingBatch{}, m.fail
	}
	raw := make([]byte, semantic.VectorBytes)
	binary.LittleEndian.PutUint32(raw, 0x3f800000)
	return semantic.EmbeddingBatch{AttemptID: in.AttemptID, Artifacts: []semantic.EmbeddingArtifact{{Bytes: raw, Digest: sha256.Sum256(raw)}}}, nil
}
func semanticHTTPFixture(t *testing.T, role string) (http.Handler, *semanticHTTPRepoFixture, *semanticHTTPModel, *materials.Limiter, *bytes.Buffer) {
	t.Helper()
	source, err := semantic.ParsedSource(documents.Citation{ID: "1", ChunkID: "1", Version: 1, Title: "课程", Location: documents.Location{Kind: "pdf_page", Unit: 1, Start: 0, End: 3}, Quote: "课😀文", URL: "/api/v1/documents/1"}, 1)
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := semantic.NewSnapshot("1", 0, []semantic.Source{source})
	if err != nil {
		t.Fatal(err)
	}
	v := make(semantic.Vector, semantic.Dimensions)
	v[0] = 1
	repo := &semanticHTTPRepoFixture{index: semantic.Index{Snapshot: snapshot, Version: strings.Repeat("a", 64), Candidates: []semantic.Candidate{{Key: source.Key, Quote: "课😀文", Vector: v}}}}
	model := &semanticHTTPModel{}
	limiter := materials.NewLimiter(nil)
	log := &bytes.Buffer{}
	fallback := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Keyword-Fallback", "true")
		w.WriteHeader(209)
	})
	h := SemanticHandler(observability.NewLogger(log), semanticAuthFixture{role: role}, &semantic.SearchService{Repo: repo, Model: model}, repo, "https://campus.test", limiter, fallback)
	return h, repo, model, limiter, log
}
func semanticHTTPRequest(h http.Handler, method, path, body string, mutate func(*http.Request)) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Authorization", "Bearer trusted")
	if method == "POST" {
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Idempotency-Key", "semantic-http-key001")
	}
	if mutate != nil {
		mutate(r)
	}
	out := httptest.NewRecorder()
	h.ServeHTTP(out, r)
	return out
}

func TestSemanticHTTPStrictNullableRebuildAndOriginalLocation(t *testing.T) {
	h, repo, _, _, _ := semanticHTTPFixture(t, "teacher")
	for _, body := range []string{`{"force":false,"retry_job_id":null}`, `{"force":true,"retry_job_id":null}`, `{"force":false,"retry_job_id":"1"}`} {
		out := semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", body, nil)
		if out.Code != 202 || out.Header().Get("Location") != "/api/v1/document-index?job_id=1" || !semantic.ValidAccepted(out.Body.Bytes(), "1") {
			t.Fatal("accepted", out.Code, out.Body.String())
		}
	}
	before := repo.writes
	for _, body := range []string{`{}`, `null`, `[]`, `{"force":false}`, `{"retry_job_id":null}`, `{"force":null,"retry_job_id":null}`, `{"Force":false,"retry_job_id":null}`, `{"force":false,"force":true,"retry_job_id":null}`, `{"force":false,"retry_job_id":null,"class_id":"2"}`, `{"force":true,"retry_job_id":"1"}`, `{"force":false,"retry_job_id":1}`, `{"force":false,"retry_job_id":"01"}`, `{"force":false,"retry_job_id":"\ud800"}`, strings.Repeat(" ", 65537)} {
		if out := semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", body, nil); out.Code != 400 {
			t.Fatal("invalid rebuild accepted", out.Code)
		}
	}
	if repo.writes != before {
		t.Fatal("malformed request persisted intent")
	}
}

func TestSemanticHTTPAuthenticationActionOriginAndClassStatuses(t *testing.T) {
	for _, role := range []string{"student", "teacher"} {
		h, repo, model, _, _ := semanticHTTPFixture(t, role)
		if out := semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", `{`, func(r *http.Request) { r.Header.Del("Authorization") }); out.Code != 401 {
			t.Fatal("anonymous body preceded authentication")
		}
		if role == "student" {
			for _, request := range []struct{ method, path string }{{"POST", "/api/v1/document-index/rebuilds"}, {"GET", "/api/v1/document-index?job_id=1"}} {
				if out := semanticHTTPRequest(h, request.method, request.path, `{`, func(r *http.Request) { r.Header.Set("X-Role", "teacher"); r.Header.Set("X-Class-ID", "2") }); out.Code != 403 {
					t.Fatal("student management", out.Code)
				}
			}
		} else {
			if out := semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", `{`, func(r *http.Request) { r.Header.Set("Origin", "https://foreign.test") }); out.Code != 403 {
				t.Fatal("foreign origin")
			}
			if out := semanticHTTPRequest(h, "GET", "/api/v1/document-index?job_id=2", "", nil); out.Code != 404 {
				t.Fatal("foreign/missing job")
			}
		}
		if repo.writes != 0 || model.calls != 0 {
			t.Fatal("unauthorized side effect")
		}
	}
}

func TestSemanticHTTPQueryValidationQuotaAndExplicitKeyword(t *testing.T) {
	h, repo, model, _, _ := semanticHTTPFixture(t, "student")
	for _, path := range []string{"/api/v1/document-search?q=x", "/api/v1/document-search?q=x&mode=keyword", "/unrelated"} {
		if out := semanticHTTPRequest(h, "GET", path, "", nil); out.Code != 209 || out.Header().Get("X-Keyword-Fallback") != "true" {
			t.Fatal("keyword contract intercepted")
		}
	}
	for _, query := range []string{"q=&mode=vector", "q=x&mode=vector&mode=hybrid", "q=x&mode=other", "q=x&mode=vector&class_id=2", "q=x&mode=vector&top_k=11", "q=%00&mode=vector", "q=%FF&mode=vector", "q=x&mode=vector&top_k=1.5"} {
		if out := semanticHTTPRequest(h, "GET", "/api/v1/document-search?"+query, "", nil); out.Code != 400 {
			t.Fatal("query accepted", out.Code)
		}
	}
	if repo.admitted != 0 || model.calls != 0 {
		t.Fatal("invalid query admitted")
	}
	repo.fail = &semantic.RateError{Seconds: 7}
	out := semanticHTTPRequest(h, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil)
	if out.Code != 429 || out.Header().Get("Retry-After") != "7" || model.calls != 0 {
		t.Fatal("quota response/model dispatch")
	}
}

func TestSemanticHTTPSharedWriteQuotaAndHeadersStayPrivate(t *testing.T) {
	h, repo, model, limiter, log := semanticHTTPFixture(t, "teacher")
	for i := 0; i < 11; i++ {
		limiter.Allow("1")
	}
	out := semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", `{"force":false,"retry_job_id":null}`, nil)
	if out.Code != 202 {
		t.Fatal("12th shared writer", out.Code)
	}
	if out = semanticHTTPRequest(h, "POST", "/api/v1/document-index/rebuilds", `{"force":false,"retry_job_id":null}`, nil); out.Code != 429 || out.Header().Get("Retry-After") == "" || repo.writes != 1 {
		t.Fatal("shared write quota")
	}
	model.fail = errors.New("private upstream callback detail")
	out = semanticHTTPRequest(h, "GET", "/api/v1/document-search?mode=hybrid&q="+url.QueryEscape("不要记录这个查询😀"), "", func(r *http.Request) { r.Header.Set("X-Request-ID", "client-supplied-id") })
	if out.Code != 503 || out.Header().Get("Cache-Control") != "no-store" || len(out.Header().Get("X-Request-ID")) != 32 || out.Header().Get("X-Request-ID") == "client-supplied-id" {
		t.Fatal("dependency/error envelope", out.Code)
	}
	if strings.Contains(out.Body.String(), "private upstream") || strings.Contains(log.String(), "不要记录") || strings.Contains(log.String(), "trusted-session") || strings.Contains(log.String(), "Bearer trusted") {
		t.Fatal("private content leaked")
	}
	event := semanticObservationLog(t, log)
	if event["status"] != float64(503) || event["outcome"] != "error" || event["request_id"] != out.Header().Get("X-Request-ID") || event["top1_cosine"] != nil || event["candidate_count"] != float64(1) {
		t.Fatal("failed observation", event)
	}
	good, _, _, _, goodLog := semanticHTTPFixture(t, "student")
	positive := semanticHTTPRequest(good, "GET", "/api/v1/document-search?mode=vector&q="+url.QueryEscape("不要记录这个查询😀"), "", nil)
	var body map[string]any
	if positive.Code != 200 || json.Unmarshal(positive.Body.Bytes(), &body) != nil || len(body) != 3 || body["mode"] != "vector" || body["index_version"] == nil || body["items"] == nil {
		t.Fatal("observation altered public JSON")
	}
	event = semanticObservationLog(t, goodLog)
	if event["outcome"] != "success" || event["decision"] != "eligible" || event["top1_cosine"] != float64(1) || event["selected_count"] != float64(1) || event["request_id"] != positive.Header().Get("X-Request-ID") || strings.Contains(goodLog.String(), "不要记录") || strings.Contains(goodLog.String(), "课😀文") {
		t.Fatal("positive observation/privacy", event)
	}
	if semanticFinite(math.NaN()) != nil || semanticFinite(math.Inf(1)) != nil || semanticFinite(-1) != nil {
		t.Fatal("nonfinite phase escaped")
	}
	badNumber := math.NaN()
	badLog := &bytes.Buffer{}
	writer := &responseWriter{ResponseWriter: httptest.NewRecorder(), status: 503}
	writer.Header().Set("X-Request-ID", strings.Repeat("a", 32))
	logSemanticObservation(observability.NewLogger(badLog), writer, semantic.Mode("private-mode"), semantic.SearchObservation{Rank: semantic.RankObservation{Decision: "private-decision", Top1: &badNumber}})
	event = semanticObservationLog(t, badLog)
	if event["mode"] != "invalid" || event["decision"] != "not_ranked" || event["top1_cosine"] != nil || strings.Contains(badLog.String(), "private-mode") || strings.Contains(badLog.String(), "private-decision") {
		t.Fatal("untrusted diagnostic metadata escaped")
	}
}

func semanticObservationLog(t *testing.T, log *bytes.Buffer) map[string]any {
	t.Helper()
	allowed := strings.Fields("ts level module message request_id method path status duration_ms mode outcome decision candidate_count literal_count selected_count top1_cosine top10_cosine gap admission_ms load_ms model_ms rank_ms verify_ms index_ms search_ms")
	var event map[string]any
	count := 0
	for _, line := range strings.Split(strings.TrimSpace(log.String()), "\n") {
		var row map[string]any
		if json.Unmarshal([]byte(line), &row) != nil {
			t.Fatal("non-JSON log")
		}
		if row["module"] != "semantic" {
			continue
		}
		event = row
		count++
		if len(row) != len(allowed) {
			t.Fatal("diagnostic field drift", len(row))
		}
		for _, key := range allowed {
			if _, ok := row[key]; !ok {
				t.Fatal("missing numeric log field", key)
			}
		}
		if row["message"] != "semantic search evaluated" || row["path"] != "/api/v1/document-search" || row["method"] != "GET" {
			t.Fatal("untrusted diagnostic labels")
		}
		for _, key := range []string{"duration_ms", "admission_ms", "load_ms", "model_ms", "rank_ms", "verify_ms", "index_ms", "search_ms"} {
			value, ok := row[key].(float64)
			if !ok || value < 0 || math.IsNaN(value) || math.IsInf(value, 0) {
				t.Fatal("invalid numeric duration", key)
			}
		}
	}
	if count != 1 {
		t.Fatal("exactly one numeric diagnostic required", count)
	}
	return event
}

func TestSemanticHTTPDeadlineStartsBeforeAuthentication(t *testing.T) {
	_, repo, model, limiter, _ := semanticHTTPFixture(t, "student")
	auth := semanticAuthFixture{role: "student", check: func(ctx context.Context) {
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > 11*time.Second {
			t.Fatal("route deadline starts too late")
		}
		<-ctx.Done()
	}}
	h := SemanticHandler(slog.New(slog.NewJSONHandler(io.Discard, nil)), auth, &semantic.SearchService{Repo: repo, Model: model}, repo, "https://campus.test", limiter, http.NotFoundHandler())
	r := httptest.NewRequest("GET", "/api/v1/document-search?q=x&mode=vector", nil)
	r.Header.Set("Authorization", "Bearer trusted")
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Millisecond)
	defer cancel()
	r = r.WithContext(ctx)
	out := httptest.NewRecorder()
	start := time.Now()
	h.ServeHTTP(out, r)
	if out.Code != 504 || time.Since(start) > 500*time.Millisecond || repo.admitted != 0 || model.calls != 0 {
		t.Fatal("auth deadline/side effect", out.Code)
	}
}

func TestSemanticHTTPRealKeepAliveBodyReadHonorsTwoSecondDeadline(t *testing.T) {
	h, _, model, _, _ := semanticHTTPFixture(t, "student")
	server := httptest.NewServer(h)
	defer server.Close()
	conn, err := net.Dial("tcp", strings.TrimPrefix(server.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(4 * time.Second))
	start := time.Now()
	fmt.Fprintf(conn, "GET /api/v1/document-search?q=x&mode=vector HTTP/1.1\r\nHost: campus.test\r\nAuthorization: Bearer trusted\r\nContent-Length: 1\r\n\r\n")
	raw, err := io.ReadAll(conn)
	if err != nil {
		t.Fatal("body drain did not finish by deadline", err)
	}
	if !bytes.Contains(raw, []byte("504 Gateway Timeout")) || time.Since(start) > 3*time.Second || model.calls != 0 {
		t.Fatal("semantic keepalive body deadline", string(raw))
	}
}

func TestSemanticHTTPSuccessUsesServiceAndReturnsOnlyAuthorizedCitation(t *testing.T) {
	h, repo, model, _, _ := semanticHTTPFixture(t, "student")
	out := semanticHTTPRequest(h, "GET", "/api/v1/document-search?q="+url.QueryEscape("　课😀　")+"&mode=vector&top_k=1", "", nil)
	var result semantic.SearchResult
	if json.Unmarshal(out.Body.Bytes(), &result) != nil || out.Code != 200 || len(result.Items) != 1 || result.IndexVersion != repo.index.Version || repo.admitted != 1 || repo.verified != 1 || model.calls != 1 {
		t.Fatal("actual service path", out.Code, out.Body.String())
	}
}
