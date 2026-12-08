package httpserver_test

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/runtimeapp"
)

type assistantAuthFixture map[string]identity.Principal

func (a assistantAuthFixture) Me(_ context.Context, token string) (identity.Principal, error) {
	p, ok := a[token]
	if !ok {
		return p, identity.ErrUnauthenticated
	}
	return p, nil
}

const assistantQuote = "问题 空流 超时 取消 断开 原文"

type assistantSources struct{ repo *mysqlstore.Store }

func (s assistantSources) SearchMaterials(ctx context.Context, p identity.Principal, question string, limit int) (materials.SearchResult, error) {
	if question == "故障" {
		return materials.SearchResult{}, identity.ErrUnavailable
	}
	return s.repo.SearchMaterials(ctx, p, question, limit)
}

type assistantModelFixture struct {
	opens     atomic.Int32
	cancelled atomic.Int32
}

func (m *assistantModelFixture) Open(_ context.Context, input assistant.Input) (assistant.Stream, error) {
	m.opens.Add(1)
	if len(input.Sources) != 1 || input.Sources[0] != assistantQuote {
		return nil, identity.ErrUnavailable
	}
	return &assistantTestStream{question: input.Question, owner: m}, nil
}

type assistantTestStream struct {
	question string
	owner    *assistantModelFixture
	sent     bool
}

func (s *assistantTestStream) Next(ctx context.Context) (assistant.Event, error) {
	if !s.sent {
		s.sent = true
		if s.question == "空流" {
			return assistant.Event{Kind: "done"}, nil
		}
		return assistant.Event{Kind: "token", Text: "答案"}, nil
	}
	switch s.question {
	case "取消", "断开":
		<-ctx.Done()
		s.owner.cancelled.Add(1)
		return assistant.Event{}, ctx.Err()
	case "超时":
		return assistant.Event{}, context.DeadlineExceeded
	default:
		return assistant.Event{Kind: "done", Usage: &assistant.Usage{Input: 5, Output: 2}}, nil
	}
}

func (*assistantTestStream) Close() error { return nil }

func TestAssistantIsolatedHTTPSMySQL(t *testing.T) {
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	if dsn == "" {
		t.Skip("isolated assistant MySQL fixture required")
	}
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal("database unavailable")
	}
	t.Cleanup(func() { db.Close() })
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	migration := migrations.Executor{DB: db, Database: cfg.DBName}
	if err = migration.Up(ctx, 9); err != nil {
		t.Fatal(err)
	}
	t.Run("standalone assignment scope before classroom upgrade", func(t *testing.T) { testStandaloneAssignmentScope(t, db) })
	repo := assistant.Store{DB: db}
	if err = repo.Install(ctx); err != nil {
		t.Fatal(err)
	}
	if err = (&mysqlstore.Store{DB: db}).InstallAssignmentFiles(ctx); err != nil {
		t.Fatal(err)
	}
	if err = migration.Check(ctx, 9); err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		"INSERT INTO users(id,username,password_hash,role) VALUES (1,'owner','fixture','student'),(2,'peer','fixture','student'),(3,'outsider','fixture','teacher')",
		"INSERT INTO classes(id,stable_key,name) VALUES (1,'source','source'),(2,'other','other')",
		"INSERT INTO class_memberships(user_id,class_id) VALUES (1,1),(2,1),(3,2)",
		`INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES
(REPEAT('1',32),1,1,1,1,UNHEX(REPEAT('01',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('2',32),2,1,1,1,UNHEX(REPEAT('02',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('3',32),3,2,1,1,UNHEX(REPEAT('03',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)`,
	} {
		if _, err = db.ExecContext(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	for _, source := range []struct {
		id   int
		body string
	}{{1, assistantQuote}, {2, "问题 隔离标记"}} {
		if _, err = db.ExecContext(ctx, `INSERT INTO materials(id,class_id,created_by,title,version,index_status,raw_bytes,size_bytes,body,created_at)
VALUES(?,?,?,'原始资料',1,'ready',?,?,?,UTC_TIMESTAMP(3))`, source.id, source.id, source.id, source.body, len(source.body), source.body); err != nil {
			t.Fatal(err)
		}
		if _, err = db.ExecContext(ctx, `INSERT INTO material_chunks(id,class_id,material_id,material_version,ordinal,char_start,char_end,quote)
VALUES(?,?,?,1,0,0,?,?)`, source.id, source.id, source.id, len([]rune(source.body)), source.body); err != nil {
			t.Fatal(err)
		}
	}
	auth := assistantAuthFixture{
		"owner":    {UserID: "1", SessionID: strings.Repeat("1", 32), SessionVersion: 1, ClassID: "1", Role: "student"},
		"peer":     {UserID: "2", SessionID: strings.Repeat("2", 32), SessionVersion: 1, ClassID: "1", Role: "student"},
		"outsider": {UserID: "3", SessionID: strings.Repeat("3", 32), SessionVersion: 1, ClassID: "2", Role: "teacher"},
	}
	if os.Getenv("ASSISTANT_TEST_MODE") == "deepseek-live" {
		testAssistantLive(t, ctx, db, repo, auth)
		return
	}
	model := &assistantModelFixture{}
	h := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, repo, assistantSources{&mysqlstore.Store{DB: db}}, model, "https://campus.test", http.NotFoundHandler())
	s := httptest.NewTLSServer(h)
	defer s.Close()
	request := func(method, path, token, body string, want int) *http.Response {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, s.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		req.Header.Set("Content-Type", "application/json")
		res, err := s.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			data, _ := io.ReadAll(res.Body)
			res.Body.Close()
			t.Fatalf("%s: got %d, want %d: %s", path, res.StatusCode, want, data)
		}
		return res
	}
	read := func(res *http.Response) string {
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	base := "/api/v1/conversations"
	if got := read(request("POST", base, "owner", "", 201)); !strings.Contains(got, `"conversation_id":"1"`) {
		t.Fatal(got)
	}
	base += "/1"
	message := func(key, content string) string {
		data, _ := json.Marshal(map[string]string{"client_message_id": "message-fixture-" + key, "content": content})
		return string(data)
	}
	start := func(key, question string, want int) *http.Response {
		return request("POST", base+"/messages", "owner", message(key, question), want)
	}
	turn := func(id string) string { return base + "/turns/" + id }
	normal := read(start("one", "问题", 200))
	if !strings.Contains(normal, "event: meta") || !strings.Contains(normal, "event: token") ||
		strings.Count(normal, "event: done") != 1 || !strings.Contains(normal, `"input_tokens":5`) ||
		!strings.Contains(normal, `"url":"/api/v1/materials/1"`) || strings.Contains(normal, "隔离标记") {
		t.Fatal(normal)
	}
	if got := read(start("one", "问题", 409)); !strings.Contains(got, "TURN_EXISTS") || !strings.Contains(got, turn("1")) {
		t.Fatal(got)
	}
	if got := read(start("one", "其他", 409)); !strings.Contains(got, "IDEMPOTENCY_CONFLICT") {
		t.Fatal(got)
	}
	read(request("POST", turn("1")+"/cancel", "owner", "", 409))
	read(request("GET", turn("1"), "peer", "", 404))
	read(request("GET", turn("1"), "outsider", "", 404))
	read(request("GET", turn("1"), "", "", 401))
	read(request("POST", base+"/messages", "peer", message("denied", "问题"), 404))
	if got := read(start("no", "未找到", 200)); !strings.Contains(got, assistant.NoSources) || !strings.Contains(got, `"usage":null`) {
		t.Fatal(got)
	}
	read(start("failed", "故障", 503))
	if got := read(start("empty", "空流", 200)); !strings.Contains(got, "GENERATION_FAILED") || strings.Contains(got, "event: done") {
		t.Fatal(got)
	}
	if got := read(start("timeout", "超时", 200)); !strings.Contains(got, "UPSTREAM_TIMEOUT") {
		t.Fatal(got)
	}
	if got := read(request("GET", turn("5"), "owner", "", 200)); !strings.Contains(got, `"status":"partial"`) {
		t.Fatal(got)
	}
	cancelled := start("cancel", "取消", 200)
	reader := bufio.NewReader(cancelled.Body)
	for i := 0; i < 6; i++ {
		if _, err = reader.ReadString('\n'); err != nil {
			t.Fatal(err)
		}
	}
	read(request("POST", turn("6")+"/cancel", "owner", "", 202))
	rest, _ := io.ReadAll(reader)
	cancelled.Body.Close()
	if strings.Count(string(rest), "event: error") != 1 || !strings.Contains(string(rest), "CANCELLED") {
		t.Fatal(string(rest))
	}
	read(request("POST", turn("6")+"/cancel", "owner", "", 200))
	disconnected := start("disconnect", "断开", 200)
	reader = bufio.NewReader(disconnected.Body)
	for i := 0; i < 6; i++ {
		if _, err = reader.ReadString('\n'); err != nil {
			t.Fatal(err)
		}
	}
	disconnected.Body.Close()
	for {
		got := read(request("GET", turn("7"), "owner", "", 200))
		if strings.Contains(got, `"status":"partial"`) {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal(got)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if model.opens.Load() != 5 || model.cancelled.Load() != 2 {
		t.Fatalf("unexpected sends or cancellations: %d, %d", model.opens.Load(), model.cancelled.Load())
	}
	t.Run("duplicate and restart recovery", func(t *testing.T) {
		var fresh atomic.Int32
		var wg sync.WaitGroup
		for i := 0; i < 8; i++ {
			wg.Go(func() {
				row, created, err := repo.Begin(ctx, auth["owner"], "1", "message-fixture-parallel", "question", true)
				if err != nil || row.ID != "8" {
					t.Errorf("parallel turn: %v %+v", err, row)
				}
				if created {
					fresh.Add(1)
				}
			})
		}
		wg.Wait()
		if fresh.Load() != 1 {
			t.Fatal(fresh.Load())
		}
		if existing, fresh, err := repo.Begin(ctx, auth["owner"], "1", "message-fixture-parallel", "question", false); err != nil || fresh || existing.ID != "8" {
			t.Fatalf("duplicate while busy: %v %+v", err, existing)
		}
		if _, _, err := repo.Begin(ctx, auth["owner"], "1", "message-fixture-busy", "question", false); !errors.Is(err, assistant.ErrCapacity) {
			t.Fatalf("new turn while busy: %v", err)
		}
		if _, err := db.ExecContext(ctx, "UPDATE assistant_turns SET deadline_at=UTC_TIMESTAMP(3)-INTERVAL 2 SECOND WHERE id=8"); err != nil {
			t.Fatal(err)
		}
		restarted := assistant.Store{DB: db}
		row, err := restarted.Get(ctx, auth["owner"], "1", "8")
		if err != nil || row.Status != "failed" || row.Error.Code != "STREAM_INTERRUPTED" {
			t.Fatalf("%v %+v", err, row)
		}
		child := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestAssistantCrashFixture$")
		child.Env = append(os.Environ(), "ASSISTANT_TEST_CHILD_PROCESS=1")
		stdout, err := child.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err = child.Start(); err != nil {
			t.Fatal(err)
		}
		line, err := bufio.NewReader(stdout).ReadString('\n')
		kill := child.Process.Kill()
		wait := child.Wait()
		if err != nil || line != "9\n" || kill != nil || wait == nil {
			t.Fatalf("child did not terminate after persisted token: %q %v %v %v", line, err, kill, wait)
		}
		row, err = restarted.Get(ctx, auth["owner"], "1", "9")
		if err != nil || row.Status != "generating" || row.LastSeq != 1 {
			t.Fatalf("lost persisted in-flight result: %v %+v", err, row)
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(time.Until(row.Deadline) + 100*time.Millisecond):
		}
		row, err = restarted.Get(ctx, auth["owner"], "1", "9")
		if err != nil || row.Status != "partial" || row.Text != "中断前内容" || model.opens.Load() != 5 {
			t.Fatalf("recovery failed or replayed: %v %+v", err, row)
		}
		if _, err = db.ExecContext(ctx, "UPDATE sessions SET revoked=TRUE WHERE user_id=1"); err != nil {
			t.Fatal(err)
		}
		if _, err = restarted.Get(ctx, auth["owner"], "1", "1"); !errors.Is(err, identity.ErrNotFound) {
			t.Fatalf("revoked session received %v", err)
		}
	})
	t.Run("runtime opt-in and existing routes", func(t *testing.T) {
		raw, err := os.ReadFile("/fixtures/test.env")
		if err != nil {
			t.Fatal(err)
		}
		values := map[string]string{
			"AUTH_TRUSTED_ORIGIN":      "https://campus.test",
			"AUTH_TRUSTED_PROXY_CIDRS": "127.0.0.1/32",
			"MODEL_GATEWAY_URL":        "http://model-gateway:8093",
			"MODEL_GATEWAY_TOKEN":      strings.Repeat("a", 64),
		}
		for _, line := range strings.Split(string(raw), "\n") {
			if key, value, ok := strings.Cut(line, "="); ok {
				values[key] = value
			}
		}
		lookup := func(key string) (string, bool) { value, ok := values[key]; return value, ok }
		var credential [32]byte
		if _, err := rand.Read(credential[:]); err != nil {
			t.Fatal(err)
		}
		access := base64.RawURLEncoding.EncodeToString(credential[:])
		hash, err := identity.Digest(access)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.ExecContext(ctx, "INSERT INTO access_credentials(token_hash,session_id,session_version,expires_at) VALUES (?, ?, 1, UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", hash[:], auth["peer"].SessionID); err != nil {
			t.Fatal(err)
		}
		var logs strings.Builder
		logger := slog.New(slog.NewTextHandler(&logs, nil))
		for _, candidate := range []struct {
			constructor        func(context.Context, func(string) (string, bool), *slog.Logger) (http.Handler, func() error, error)
			conversationStatus int
		}{{runtimeapp.New, 404}, {runtimeapp.NewAssistant, 401}} {
			handler, closeApp, err := candidate.constructor(ctx, lookup, logger)
			if err != nil {
				t.Fatal(err)
			}
			for _, check := range []struct {
				method, path string
				status       int
			}{
				{"GET", "/health", 200}, {"GET", "/api/v1/document-index", 401},
				{"POST", "/api/v1/conversations", candidate.conversationStatus},
			} {
				w := httptest.NewRecorder()
				handler.ServeHTTP(w, httptest.NewRequest(check.method, check.path, nil))
				if w.Code != check.status {
					closeApp()
					t.Fatalf("%s: %d want %d", check.path, w.Code, check.status)
				}
			}
			if candidate.conversationStatus == http.StatusUnauthorized {
				create := httptest.NewRequest("POST", "/api/v1/conversations", nil)
				create.Header.Set("Authorization", "Bearer "+access)
				created := httptest.NewRecorder()
				handler.ServeHTTP(created, create)
				var conversation struct {
					ID string `json:"conversation_id"`
				}
				if created.Code != 201 || json.Unmarshal(created.Body.Bytes(), &conversation) != nil || conversation.ID == "" {
					closeApp()
					t.Fatalf("creation at the opt-in entry: %d %s", created.Code, created.Body.String())
				}
				post := httptest.NewRequest("POST", "/api/v1/conversations/"+conversation.ID+"/messages",
					strings.NewReader(message("missing-gateway", "问题")))
				post.Header.Set("Authorization", "Bearer "+access)
				post.Header.Set("Content-Type", "application/json")
				unavailable := httptest.NewRecorder()
				handler.ServeHTTP(unavailable, post)
				if unavailable.Code != 503 || !strings.Contains(unavailable.Body.String(), "DEPENDENCY_UNAVAILABLE") {
					closeApp()
					t.Fatalf("unexpected dependency failure: %d %s", unavailable.Code, unavailable.Body.String())
				}
			}
			request := httptest.NewRequest("GET", "/api/v1/document-search?q=sample&mode=keyword", nil)
			request.Header.Set("Authorization", "Bearer "+access)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, request)
			if w.Code != 200 || !strings.Contains(w.Body.String(), `"mode":"keyword"`) {
				closeApp()
				t.Fatalf("keyword degraded: %d %s", w.Code, w.Body.String())
			}
			if err = closeApp(); err != nil {
				t.Fatal(err)
			}
		}
		if strings.Contains(logs.String(), access) || strings.Contains(logs.String(), values["MODEL_GATEWAY_TOKEN"]) {
			t.Fatal("request credentials entered the application log")
		}
	})
	t.Run("personal workspace across accounts classes and conversations", func(t *testing.T) { testPersonalWorkspace(t, repo, auth) })
	t.Run("answer files ownership atomic submit and originals", func(t *testing.T) { testAssignmentFiles(t, repo, auth) })
	t.Run("visual originals remain private after permission changes", func(t *testing.T) { testAssistantVisualOriginalIsolation(t, repo, auth) })
	t.Run("PMC account credentials routing revocation and usage", func(t *testing.T) { testPersonalModels(t, repo) })
	t.Run("external credentials consent execution and memory isolation", func(t *testing.T) { testAgentWorkspace(t, repo, auth) })
	t.Run("EL-01 EL-02 saved evidence and private teacher correction", func(t *testing.T) { testAnswerEvidence(t, repo, auth) })
	t.Run("explicit sources ownership excerpts and model inputs", func(t *testing.T) { testSelectedSources(t, repo, auth) })
	t.Run("OWR retired APIs reject without mutation or model dispatch", func(t *testing.T) { testRetiredWorkspaces(t, repo) })
	t.Run("RR private questions immutable answers and versioned evidence", func(t *testing.T) { testReviewRechecks(t, repo) })
	t.Run("learning insights current items and private help", func(t *testing.T) { testLearningInsights(t, repo) })
	t.Run("targeted assignment visibility and replay", func(t *testing.T) { testTargetedAssignmentAccess(t, repo) })
}

func TestAssistantCrashFixture(t *testing.T) {
	if os.Getenv("ASSISTANT_TEST_CHILD_PROCESS") != "1" {
		t.Skip("owned process fixture")
	}
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	repo := assistant.Store{DB: db}
	p := identity.Principal{UserID: "1", ClassID: "1", Role: "student", SessionID: strings.Repeat("1", 32), SessionVersion: 1}
	row, fresh, err := repo.Begin(context.Background(), p, "1", "message-fixture-process", "问题", true)
	if err != nil || !fresh {
		t.Fatalf("%v %+v", err, row)
	}
	ok, err := repo.Append(context.Background(), p, row, 1, "中断前内容")
	if err != nil || !ok {
		t.Fatalf("persisted token: %v %v", ok, err)
	}
	fmt.Println(row.ID)
	for {
		time.Sleep(time.Hour)
	}
}
