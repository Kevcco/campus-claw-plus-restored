//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

type semanticHTTPActor struct {
	client *http.Client
	auth   identity.AuthSession
	name   string
}
type semanticHTTPModelFixture struct {
	documents, queries atomic.Int64
	failure            atomic.Int32
	mu                 sync.Mutex
	hook               func()
}

func (m *semanticHTTPModelFixture) Embed(ctx context.Context, in semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	if in.Purpose == "query" {
		m.queries.Add(1)
		m.mu.Lock()
		hook := m.hook
		m.hook = nil
		m.mu.Unlock()
		if hook != nil {
			hook()
		}
		switch m.failure.Load() {
		case 1:
			return semantic.EmbeddingBatch{}, semantic.ErrEmbeddingUnavailable
		case 2:
			return semantic.EmbeddingBatch{}, context.DeadlineExceeded
		}
	} else {
		m.documents.Add(1)
	}
	if err := ctx.Err(); err != nil {
		return semantic.EmbeddingBatch{}, err
	}
	return buildBatch(in.AttemptID), nil
}

type semanticHTTPFixture struct {
	db       *sql.DB
	store    *mysqlstore.Store
	server   *httptest.Server
	model    *semanticHTTPModelFixture
	actors   map[string]*semanticHTTPActor
	password string
	logs     bytes.Buffer
	records  []map[string]any
	review   ocrreview.Review
	stop     context.CancelFunc
	done     chan struct{}
}

func semanticTLSFixture(t *testing.T, suffix string) *semanticHTTPFixture {
	t.Helper()
	db := epochDB(t, "http_"+suffix, 9)
	teacher, _, _ := sourcePrincipals(t, db)
	execSQL(t, db, "INSERT INTO users(id,username,password_hash,role) VALUES(4,'http_other_student','unusable','student')")
	execSQL(t, db, "INSERT INTO class_memberships VALUES(4,2,1)")
	var random [24]byte
	if _, err := rand.Read(random[:]); err != nil {
		t.Fatal(err)
	}
	password := base64.RawURLEncoding.EncodeToString(random[:])
	hash, err := identity.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	execSQL(t, db, "UPDATE users SET password_hash=?", hash)
	f := &semanticHTTPFixture{db: db, store: &mysqlstore.Store{DB: db, ImageOriginals: true}, model: &semanticHTTPModelFixture{}, actors: map[string]*semanticHTTPActor{}, password: password, done: make(chan struct{})}
	sourceParsed(t, db, "http-source-key001")
	f.review = sourceReviewed(t, db, teacher)
	f.server = httptest.NewUnstartedServer(nil)
	origin := "https://" + f.server.Listener.Addr().String()
	auth, err := identity.New(f.store, nil, origin)
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewJSONHandler(&f.logs, nil))
	clock := time.Now()
	limiter := materials.NewLimiter(func() time.Time { return clock })
	h := httpserver.IdentityHandler(logger, auth, f.store, config.Identity{Origin: origin}, identity.NewLimiter(nil))
	h = httpserver.MaterialsHandler(logger, auth, &materials.Service{Repo: f.store}, origin, limiter, h)
	h = httpserver.DocumentsHandler(logger, auth, &documents.Service{Repo: f.store, ImageOriginals: true}, origin, limiter, h)
	h = httpserver.OCRHandler(logger, auth, &ocrreview.Store{DB: db, SemanticIndex: true}, origin, limiter, h)
	h = httpserver.SemanticHandler(logger, auth, &semantic.SearchService{Repo: f.store, Model: f.model}, f.store, origin, limiter, h)
	f.server.Config.Handler = h
	f.server.StartTLS()
	transport := f.server.Client().Transport.(*http.Transport)
	if transport.TLSClientConfig == nil || transport.TLSClientConfig.InsecureSkipVerify {
		t.Fatal("fixture TLS not verified")
	}
	t.Cleanup(func() {
		if f.stop != nil {
			f.stop()
			<-f.done
		}
		f.server.Close()
		for _, a := range f.actors {
			for _, private := range []string{a.auth.AccessToken, a.auth.Principal.SessionID, f.password} {
				if private != "" && strings.Contains(f.logs.String(), private) {
					t.Error("private identity data entered HTTP logs")
				}
			}
		}
	})
	for label, name := range map[string]string{"teacher-a": "ocr_migration_teacher", "student-a": "source_student", "teacher-b": "source_other_teacher", "student-b": "http_other_student"} {
		jar, _ := cookiejar.New(nil)
		client := *f.server.Client()
		client.Jar = jar
		client.Timeout = 5 * time.Second
		a := &semanticHTTPActor{client: &client, name: name}
		f.actors[label] = a
		f.login(t, a)
	}
	ctx, stop := context.WithCancel(context.Background())
	f.stop = stop
	go func() { defer close(f.done); (&semantic.Builder{Repo: f.store, Model: f.model}).Run(ctx) }()
	return f
}

func (f *semanticHTTPFixture) login(t *testing.T, a *semanticHTTPActor) {
	t.Helper()
	raw, _ := json.Marshal(map[string]string{"username": a.name, "password": f.password})
	status, body, _ := f.call(t, a, "POST", "/api/v1/auth/login", string(raw), nil)
	if status != 200 || json.Unmarshal(body, &a.auth) != nil || a.auth.AccessToken == "" {
		t.Fatal("actual login failed", status)
	}
}
func (f *semanticHTTPFixture) call(t *testing.T, a *semanticHTTPActor, method, path, body string, headers map[string]string) (int, []byte, http.Header) {
	t.Helper()
	request, err := http.NewRequest(method, f.server.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if a != nil && a.auth.AccessToken != "" {
		request.Header.Set("Authorization", "Bearer "+a.auth.AccessToken)
	}
	if method == "POST" {
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Origin", f.server.URL)
	}
	for k, v := range headers {
		request.Header.Set(k, v)
	}
	client := f.server.Client()
	if a != nil {
		client = a.client
	}
	response, err := client.Do(request)
	if err != nil {
		t.Fatal("verified HTTPS request failed", err)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal("read HTTPS response", err)
	}
	if strings.HasPrefix(path, "/api/v1/document-index") || strings.HasPrefix(path, "/api/v1/document-search") {
		var value any
		if json.Unmarshal(raw, &value) != nil {
			t.Fatal("business response is not JSON", response.StatusCode)
		}
		if response.Header.Get("Cache-Control") != "no-store" || len(response.Header.Get("X-Request-ID")) != 32 {
			t.Fatal("response closure headers")
		}
		f.records = append(f.records, map[string]any{"path": strings.Split(path, "?")[0], "method": strings.ToLower(method), "status": response.StatusCode, "body": value, "headers": map[string]string{"Location": response.Header.Get("Location"), "Retry-After": response.Header.Get("Retry-After"), "Cache-Control": response.Header.Get("Cache-Control")}})
	}
	return response.StatusCode, raw, response.Header.Clone()
}
func (f *semanticHTTPFixture) rebuild(t *testing.T, actor, key string) (string, []byte) {
	t.Helper()
	code, raw, headers := f.call(t, f.actors[actor], "POST", "/api/v1/document-index/rebuilds", `{"force":false,"retry_job_id":null}`, map[string]string{"Idempotency-Key": key})
	if code != 202 {
		t.Fatal("HTTPS rebuild acceptance", code)
	}
	id := acceptedJob(t, raw)
	if headers.Get("Location") != "/api/v1/document-index?job_id="+id {
		t.Fatal("status Location")
	}
	return id, raw
}
func (f *semanticHTTPFixture) wait(t *testing.T, actor, id string) {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		code, raw, _ := f.call(t, f.actors[actor], "GET", "/api/v1/document-index?job_id="+id, "", nil)
		var state struct {
			State string        `json:"state"`
			Job   *semantic.Job `json:"job"`
		}
		if code != 200 || json.Unmarshal(raw, &state) != nil {
			t.Fatal("HTTPS status", code)
		}
		if state.Job != nil && state.Job.State == "succeeded" && state.State == "ready" {
			return
		}
		if state.Job != nil && state.Job.State == "failed" {
			t.Fatal("component build failed", state.Job.Failure)
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("bounded HTTP build did not complete")
}
func (f *semanticHTTPFixture) csrf(t *testing.T, a *semanticHTTPActor) string {
	t.Helper()
	code, raw, _ := f.call(t, a, "GET", "/api/v1/auth/csrf", "", nil)
	var out struct {
		Token string `json:"csrf_token"`
	}
	if code != 200 || json.Unmarshal(raw, &out) != nil || out.Token == "" {
		t.Fatal("actual CSRF", code)
	}
	return out.Token
}
func (f *semanticHTTPFixture) export(t *testing.T, name string) {
	t.Helper()
	raw, err := json.Marshal(f.records)
	if err != nil || os.WriteFile("/evidence/semantic-http-"+name+".json", raw, 0644) != nil {
		t.Fatal("public HTTP evidence export", err)
	}
}

func TestSemanticHTTPRealTLSIdentityBuildRefreshAndTwoClassIsolation(t *testing.T) {
	f := semanticTLSFixture(t, "isolation")
	teacher, student := f.actors["teacher-a"], f.actors["student-a"]
	if code, _, _ := f.call(t, nil, "GET", "/health", "", nil); code != 200 {
		t.Fatal("actual MySQL health")
	}
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q="+url.QueryEscape("课")+"&mode=keyword", "", nil); code != 200 || f.model.queries.Load() != 0 {
		t.Fatal("old keyword path")
	}
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 503 || f.model.queries.Load() != 0 {
		t.Fatal("empty index became success/model dispatch")
	}
	for _, methodPath := range []struct{ method, path, body string }{{"GET", "/api/v1/document-index", ""}, {"POST", "/api/v1/document-index/rebuilds", `{"force":false,"retry_job_id":null}`}} {
		if code, _, _ := f.call(t, student, methodPath.method, methodPath.path, methodPath.body, map[string]string{"Idempotency-Key": "http-student-key01"}); code != 403 {
			t.Fatal("student management", code)
		}
	}
	job, original := f.rebuild(t, "teacher-a", "http-build-key001")
	f.wait(t, "teacher-a", job)
	documents := f.model.documents.Load()
	code, replay, _ := f.call(t, teacher, "POST", "/api/v1/document-index/rebuilds", `{"force":false,"retry_job_id":null}`, map[string]string{"Idempotency-Key": "http-build-key001"})
	if code != 202 || !bytes.Equal(original, replay) || f.model.documents.Load() != documents {
		t.Fatal("lost receipt replay created work")
	}
	if code, _, _ := f.call(t, f.actors["teacher-b"], "GET", "/api/v1/document-index?job_id="+job, "", nil); code != 404 {
		t.Fatal("foreign job exists")
	}
	code, raw, _ := f.call(t, student, "GET", "/api/v1/document-search?q="+url.QueryEscape("核")+"&mode=hybrid&top_k=10", "", nil)
	var result struct {
		Items []map[string]any `json:"items"`
	}
	if code != 200 || json.Unmarshal(raw, &result) != nil || len(result.Items) == 0 {
		t.Fatal("real SQL OCR search", code)
	}
	for _, item := range result.Items {
		path := item["url"].(string)
		code, body, _ := f.call(t, student, "GET", path, "", nil)
		if code != 200 {
			t.Fatal("protected citation read", code)
		}
		var value map[string]any
		if json.Unmarshal(body, &value) != nil {
			t.Fatal("citation response")
		}
		text, ok := value["body"].(string)
		if !ok {
			t.Fatal("OCR body absent")
		}
		position := item
		if location, ok := item["location"].(map[string]any); ok {
			position = location
		}
		startNumber, startOK := position["char_start"].(float64)
		endNumber, endOK := position["char_end"].(float64)
		start, end := int(startNumber), int(endNumber)
		if !startOK || !endOK || start < 0 || end < start || end > len([]rune(text)) || string([]rune(text)[start:end]) != item["quote"] {
			t.Fatal("persistent citation mismatch")
		}
	}
	queries := f.model.queries.Load()
	otherJob, _ := f.rebuild(t, "teacher-b", "http-build-key002")
	f.wait(t, "teacher-b", otherJob)
	code, raw, _ = f.call(t, f.actors["student-b"], "GET", "/api/v1/document-search?q="+url.QueryEscape("核")+"&mode=vector", "", map[string]string{"X-Class-ID": "1", "X-Role": "teacher"})
	if code != 200 || json.Unmarshal(raw, &result) != nil || len(result.Items) != 0 || f.model.queries.Load() != queries {
		t.Fatal("class filter or empty generation")
	}
	old := student.auth.AccessToken
	refreshURL, _ := url.Parse(f.server.URL + "/api/v1/auth/refresh")
	oldCookie := ""
	for _, cookie := range student.client.Jar.Cookies(refreshURL) {
		if cookie.Name == "campus_refresh" {
			oldCookie = cookie.Value
		}
	}
	if oldCookie == "" {
		t.Fatal("actual secure refresh cookie absent")
	}
	csrf := f.csrf(t, student)
	code, raw, _ = f.call(t, student, "POST", "/api/v1/auth/refresh", "", map[string]string{"X-CSRF-Token": csrf})
	if code != 200 || json.Unmarshal(raw, &student.auth) != nil || student.auth.AccessToken == "" || student.auth.AccessToken == old {
		t.Fatal("actual cookie refresh", code)
	}
	if code, _, _ := f.call(t, nil, "POST", "/api/v1/auth/refresh", "", map[string]string{"Cookie": "campus_refresh=" + oldCookie, "X-CSRF-Token": csrf}); code != 401 {
		t.Fatal("old refresh credential after rotation", code)
	}
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 200 {
		t.Fatal("search after actual refresh", code)
	}
	f.export(t, "isolation")
}

func TestSemanticHTTPRealTLSQueryQuotaFailuresAndNoModelForRejectedInputs(t *testing.T) {
	f := semanticTLSFixture(t, "quota")
	student := f.actors["student-a"]
	job, _ := f.rebuild(t, "teacher-a", "http-build-key001")
	f.wait(t, "teacher-a", job)
	for _, query := range []string{"q=x&mode=vector&class_id=1", "q=x&mode=vector&mode=hybrid", "q=%00&mode=vector", "q=x&mode=vector&top_k=11"} {
		if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?"+query, "", nil); code != 400 {
			t.Fatal("invalid search", code)
		}
	}
	if f.model.queries.Load() != 0 || semanticCount(t, f.db, "SELECT COUNT(*) FROM semantic_query_quota") != 0 {
		t.Fatal("invalid input consumed model/quota")
	}
	f.model.failure.Store(1)
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 503 {
		t.Fatal("model failure fallback", code)
	}
	f.model.failure.Store(2)
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=hybrid", "", nil); code != 504 {
		t.Fatal("timeout fallback", code)
	}
	f.model.failure.Store(0)
	for i := 0; i < 28; i++ {
		if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 200 {
			t.Fatal("under quota", code)
		}
	}
	if code, _, headers := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=hybrid", "", nil); code != 429 || headers.Get("Retry-After") == "" || f.model.queries.Load() != 30 {
		t.Fatal("31st query dispatched")
	}
	csrf := f.csrf(t, student)
	code, raw, _ := f.call(t, student, "POST", "/api/v1/auth/refresh", "", map[string]string{"X-CSRF-Token": csrf})
	if code != 200 || json.Unmarshal(raw, &student.auth) != nil {
		t.Fatal("refresh", code)
	}
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 429 || f.model.queries.Load() != 30 {
		t.Fatal("new session reset query quota")
	}
	f.export(t, "quota")
}

func TestSemanticHTTPRealTLSLogoutAndPublicationDuringModelDiscardResults(t *testing.T) {
	f := semanticTLSFixture(t, "race")
	student, teacher := f.actors["student-a"], f.actors["teacher-a"]
	job, _ := f.rebuild(t, "teacher-a", "http-build-key001")
	f.wait(t, "teacher-a", job)
	csrf := f.csrf(t, student)
	f.model.mu.Lock()
	f.model.hook = func() {
		if code, _, _ := f.call(t, student, "POST", "/api/v1/auth/logout", "", map[string]string{"X-CSRF-Token": csrf}); code != 204 {
			t.Fatal("actual logout during query", code)
		}
	}
	f.model.mu.Unlock()
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=vector", "", nil); code != 401 {
		t.Fatal("logout leaked query result", code)
	}
	f.login(t, student)
	f.review.Pages[0].Text = "教师刚发布的校对内容😀"
	body, _ := json.Marshal(f.review)
	f.model.mu.Lock()
	f.model.hook = func() {
		if code, _, _ := f.call(t, teacher, "POST", "/api/v1/documents/91/ocr-reviews", string(body), map[string]string{"Idempotency-Key": "http-review-key001"}); code != 201 {
			t.Fatal("actual review publication", code)
		}
	}
	f.model.mu.Unlock()
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q=x&mode=hybrid", "", nil); code != 503 {
		t.Fatal("stale source result leaked", code)
	}
	if code, _, _ := f.call(t, student, "GET", "/api/v1/document-search?q="+url.QueryEscape("课")+"&mode=keyword", "", nil); code != 200 {
		t.Fatal("explicit keyword unavailable")
	}
	f.export(t, "race")
}
