package httpserver_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func TestClassroomSubjectsIsolatedMySQL(t *testing.T) {
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	if dsn == "" {
		t.Skip("isolated MySQL fixture required")
	}
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal("fixture database unavailable")
	}
	t.Cleanup(func() { db.Close() })
	ctx, stop := context.WithTimeout(context.Background(), 90*time.Second)
	defer stop()
	if err = (&migrations.Executor{DB: db, Database: cfg.DBName}).Up(ctx, 9); err != nil {
		t.Fatal(err)
	}
	store := assistant.Store{DB: db}
	if err = store.Install(ctx); err != nil {
		t.Fatal(err)
	}
	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := db.ExecContext(ctx, statement, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO classes(id,stable_key,name) VALUES(1,'subject-a','甲班'),(2,'subject-b','乙班')")
	auth := assistantAuthFixture{}
	for _, account := range []struct{ id, class, role string }{{"1", "1", "teacher"}, {"2", "1", "student"}, {"3", "2", "teacher"}} {
		session := strings.Repeat(account.id, 32)
		exec("INSERT INTO users(id,username,password_hash,role) VALUES(?,?,'fixture',?)", account.id, "subject-"+account.id, account.role)
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,?)", account.id, account.class)
		exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,?,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", session, account.id, account.class, strings.Repeat(account.id, 64))
		auth[account.id] = identity.Principal{UserID: account.id, ClassID: account.class, Role: account.role, SessionID: session, SessionVersion: 1, ExpiresAt: time.Now().UTC().Add(time.Hour).Format(assignments.Timestamp)}
	}
	exec(`INSERT INTO materials(id,class_id,created_by,title,version,index_status,raw_bytes,size_bytes,body,created_at)
		VALUES(1,1,1,'同号文本',1,'ready','x',1,'x',UTC_TIMESTAMP(3)),(2,1,1,'旧资料',1,'ready','x',1,'x',UTC_TIMESTAMP(3))`)
	exec(`INSERT INTO documents(id,class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,body,page_count,attempts,created_at,updated_at)
		VALUES(1,1,1,'同号 Word','docx',1,'ready','x',UNHEX(SHA2('x',256)),1,'x',NULL,1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)),
		(2,1,1,'待处理 PDF','pdf',1,'queued','x',UNHEX(SHA2('x',256)),1,NULL,NULL,0,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`)
	for i := 1; i <= 43; i++ {
		exec("INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES(?,1,1,?,'题干',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3))", i, fmt.Sprintf("作业%d", i))
		subject := "语文"
		if i <= 21 {
			subject = "数学"
		}
		exec("INSERT INTO learning_assignment_subjects(assignment_id,class_id,subject) VALUES(?,1,?)", i, subject)
	}
	repo := &mysqlstore.Store{DB: db}
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, store, assistantSources{repo}, &assistantModelFixture{}, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: store, SubjectCatalog: repo})
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	call := func(actor, method, tail, body string, want int) []byte {
		t.Helper()
		request, err := http.NewRequestWithContext(ctx, method, server.URL+"/api/v1/learning-workspace/subjects/"+tail, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Authorization", "Bearer "+actor)
		request.Header.Set("Origin", "https://campus.test")
		request.Header.Set("Content-Type", "application/json")
		response, err := server.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		raw, err := io.ReadAll(response.Body)
		if err != nil || response.StatusCode != want {
			t.Fatalf("%s %s: status %d, want %d: %s (%v)", method, tail, response.StatusCode, want, raw, err)
		}
		return raw
	}
	call("1", "PUT", "materials/text/1", `{"previous":"","subject":"数学"}`, 200)
	call("1", "PUT", "materials/document/1", `{"previous":"","subject":"英语"}`, 200)
	call("1", "PUT", "materials/document/2", `{"previous":"","subject":"物理"}`, 200)
	call("2", "PUT", "materials/document/1", `{"previous":"英语","subject":""}`, 403)
	call("3", "PUT", "materials/document/1", `{"previous":"英语","subject":""}`, 404)
	var groups struct{ Groups []mysqlstore.SubjectGroup }
	raw := call("2", "GET", "materials", "", 200)
	if err := json.Unmarshal(raw, &groups); err != nil || len(groups.Groups) != 3 || strings.Contains(string(raw), "物理") {
		t.Fatalf("student groups lost a source or exposed the queued PDF: %s", raw)
	}
	for i, test := range []struct {
		path, kind, id string
		total          int64
		items          int
	}{
		{"materials?subject=&page=1", "text", "2", 1, 1},
		{"materials?subject=%E6%95%B0%E5%AD%A6&page=1", "text", "1", 1, 1},
		{"materials?subject=%E8%8B%B1%E8%AF%AD&page=1", "document", "1", 1, 1},
		{"assignments?subject=%E6%95%B0%E5%AD%A6&page=1", "assignment", "21", 21, 20},
		{"assignments?subject=%E6%95%B0%E5%AD%A6&page=2", "assignment", "1", 21, 1},
	} {
		var page assignments.Page[mysqlstore.SubjectItem]
		raw = call("2", "GET", test.path, "", 200)
		if err := json.Unmarshal(raw, &page); err != nil || page.Total != test.total || len(page.Items) != test.items || page.Items[0].Kind != test.kind || page.Items[0].ID != test.id {
			t.Fatalf("case %d: wrong filtered page %s (%v)", i, raw, err)
		}
	}
	call("1", "PUT", "materials/document/1", `{"previous":"英语","subject":""}`, 200)
	raw = call("2", "GET", "materials?subject=&page=1", "", 200)
	if !strings.Contains(string(raw), `"total":2`) {
		t.Fatalf("cleared label not reflected: %s", raw)
	}
}
