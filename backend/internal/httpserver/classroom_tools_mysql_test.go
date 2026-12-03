package httpserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

type countedClassroomTool struct {
	client *classroommcp.Client
	calls  chan struct{}
}

func (c countedClassroomTool) CheckStep(ctx context.Context, question string) (classroommcp.ToolResult, error) {
	c.calls <- struct{}{}
	return c.client.CheckStep(ctx, question)
}

func TestClassroomToolsIsolatedHTTPSMySQL(t *testing.T) {
	if os.Getenv("MCP_TEST_TARGET") != "http://mcp:8090" {
		t.Skip("isolated classroom tool container required")
	}
	token := os.Getenv("MCP_TEST_TOKEN")
	client, err := classroommcp.NewClient(token, os.Getenv("MCP_TEST_IP"))
	if err != nil {
		t.Fatal(err)
	}
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal("isolated database unavailable")
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	migration := migrations.Executor{DB: db, Database: cfg.DBName}
	if err = migration.Up(ctx, 9); err != nil {
		t.Fatal(err)
	}
	conversations := assistant.Store{DB: db}
	if err = conversations.Install(ctx); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{
		"INSERT INTO users(id,username,password_hash,role) VALUES (1,'owner','fixture','student'),(2,'classmate','fixture','student'),(3,'other','fixture','student')",
		"INSERT INTO classes(id,stable_key,name) VALUES (1,'source','source'),(2,'other','other')",
		"INSERT INTO class_memberships(user_id,class_id) VALUES (1,1),(2,1),(3,2)",
		`INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES
(REPEAT('1',32),1,1,1,1,UNHEX(REPEAT('01',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('2',32),2,1,1,1,UNHEX(REPEAT('02',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('3',32),3,2,1,1,UNHEX(REPEAT('03',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)`,
	} {
		if _, err = db.ExecContext(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	auth := assistantAuthFixture{
		"fixture-owner": {UserID: "1", ClassID: "1", SessionID: strings.Repeat("1", 32), SessionVersion: 1, Role: "student"},
		"fixture-peer":  {UserID: "2", ClassID: "1", SessionID: strings.Repeat("2", 32), SessionVersion: 1, Role: "student"},
		"fixture-other": {UserID: "3", ClassID: "2", SessionID: strings.Repeat("3", 32), SessionVersion: 1, Role: "student"},
	}
	id, err := conversations.Create(ctx, auth["fixture-owner"])
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logs, nil))
	counter := countedClassroomTool{client: client, calls: make(chan struct{}, 12)}
	handler := httpserver.ClassroomToolsHandler(logger, auth, conversations, counter, "https://campus.test", "1", http.NotFoundHandler())
	endpoint := "/api/v1/conversations/" + id + "/tools/check-arithmetic-step"
	site := httptest.NewTLSServer(handler)
	defer site.Close()
	call := func(user, origin, sent string, want int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, "POST", site.URL+endpoint, strings.NewReader(sent))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+user)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		reply, err := site.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer reply.Body.Close()
		raw, err := io.ReadAll(reply.Body)
		if err != nil || reply.StatusCode != want {
			t.Fatalf("wanted %d, got %d %s", want, reply.StatusCode, raw)
		}
		return raw
	}
	const body = `{"question":"84 ÷ 7 = 12"}`
	call("unknown", "", body, 401)
	call("fixture-peer", "", body, 404)
	call("fixture-other", "", body, 404)
	call("fixture-owner", "https://bad.test", body, 403)
	call("fixture-owner", "", `{"question":"84 ÷ 7 = 12","class_id":"2"}`, 400)
	if len(counter.calls) != 0 {
		t.Fatal("denied request reached the tool")
	}
	var answer classroommcp.ToolResult
	if raw := call("fixture-owner", "https://campus.test", body, 200); json.Unmarshal(raw, &answer) != nil ||
		answer.IsError || len(answer.Content) != 1 || answer.Content[0].Text != "这一步成立。" || len(counter.calls) != 1 {
		t.Fatalf("real tool binding failed: %s", raw)
	}
	wrongIP := "10.199.80.23"
	if wrongIP == os.Getenv("MCP_TEST_IP") {
		wrongIP = "10.199.80.24"
	}
	broken, err := classroommcp.NewClient(token, wrongIP)
	if err != nil {
		t.Fatal(err)
	}
	fallback := httpserver.AssistantHandler(logger, auth, conversations, nil, nil, "https://campus.test", http.NotFoundHandler())
	brokenHost := httpserver.ClassroomToolsHandler(logger, auth, conversations, broken, "https://campus.test", "1", fallback)
	for _, item := range []struct {
		path, body string
		code       int
	}{{endpoint, body, 503}, {"/api/v1/conversations", "", 201}} {
		req := httptest.NewRequest("POST", item.path, strings.NewReader(item.body))
		req.Header.Set("Authorization", "Bearer fixture-owner")
		req.Header.Set("Content-Type", "application/json")
		reply := httptest.NewRecorder()
		brokenHost.ServeHTTP(reply, req)
		if reply.Code != item.code {
			t.Fatalf("isolated failure or conversation fallback returned %d, want %d", reply.Code, item.code)
		}
	}
	if _, err = db.ExecContext(ctx, "UPDATE sessions SET revoked=1 WHERE user_id=1"); err != nil {
		t.Fatal(err)
	}
	call("fixture-owner", "", body, 404)
	if len(counter.calls) != 1 {
		t.Fatal("revoked session reached the tool")
	}
	site.Close() // Wait for deferred audit lines before reading the buffer.
	for _, secret := range []string{token, "fixture-owner", "84 ÷ 7 = 12", "这一步成立。"} {
		if strings.Contains(logs.String(), secret) {
			t.Fatal("structured logs contained private request data")
		}
	}
	if !strings.Contains(logs.String(), `"result":"denied"`) || !strings.Contains(logs.String(), `"result":"ok"`) {
		t.Fatal("missing structured authorization audit")
	}
	t.Log("real MCP tool was discovered and called once by the conversation owner; denied requests sent nothing")
}
