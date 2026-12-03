package httpserver_test

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

type retiredModel struct{ calls int }

func (m *retiredModel) Open(context.Context, assistant.Input) (assistant.Stream, error) {
	m.calls++
	return nil, fmt.Errorf("retired request reached model")
}

// OWR: authenticated legacy entry points must not expose or mutate retained data.
func testRetiredWorkspaces(t *testing.T, base assistant.Store) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: base.DB}
	if e := repo.InstallAssignmentGrading(ctx); e != nil {
		t.Fatal(e)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := base.DB.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO classes(id,stable_key,name) VALUES(801,'retained801','保留一班'),(802,'retained802','保留二班')")
	auth := assistantAuthFixture{}
	for i, role := range []string{"teacher", "teacher", "student"} {
		id := 801 + i
		sid := fmt.Sprintf("%032x", id)
		exec("INSERT INTO users(id,username,password_hash,role) VALUES(?,?,?,?)", id, fmt.Sprint("retained", id), "fixture", role)
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,801)", id)
		exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,801,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", sid, id, fmt.Sprintf("%064x", id))
		auth[fmt.Sprint(id)] = identity.Principal{UserID: fmt.Sprint(id), ClassID: "801", Role: role, SessionID: sid, SessionVersion: 1, ExpiresAt: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}
	}
	// Legacy records remain nonempty in the independent backup/restore matrix.
	exec(`INSERT INTO teacher_instruction_drafts(id,user_id,class_id,request_id,request_digest,kind,goal,sources,body,exercise,criteria) VALUES(801,801,801,REPEAT('a',32),UNHEX(REPEAT('a',64)),'lesson','保留记录','[]','保留正文','保留题目','[]')`)
	exec(`INSERT INTO teacher_instruction_attempts(id,draft_id,request_id,expected_version,state,deadline_at) VALUES(REPEAT('b',32),801,REPEAT('b',32),1,'ready',UTC_TIMESTAMP(3))`)
	exec(`INSERT INTO classroom_course_nodes(id,class_id,name) VALUES(801,801,'保留记录')`)
	exec(`INSERT INTO classroom_course_links(class_id,kind,content_id,node_id) VALUES(801,'material',801,801)`)
	exec(`INSERT INTO assistant_context_presets(id,user_id,class_id,name,node_id,sources,skill_ids) VALUES(801,801,801,'保留记录',801,'[]','[]')`)
	tables := []string{"teacher_instruction_drafts", "teacher_instruction_attempts", "classroom_course_nodes", "classroom_course_links", "assistant_context_presets", "assistant_conversations", "assistant_turns"}
	snapshot := func() string {
		t.Helper()
		var out strings.Builder
		for _, table := range tables {
			rows, e := base.DB.QueryContext(ctx, "SELECT * FROM "+table)
			if e != nil {
				t.Fatal(e)
			}
			cols, _ := rows.Columns()
			for rows.Next() {
				values := make([]any, len(cols))
				ptrs := make([]any, len(cols))
				for i := range values {
					ptrs[i] = &values[i]
				}
				if e = rows.Scan(ptrs...); e != nil {
					t.Fatal(e)
				}
				fmt.Fprint(&out, values)
			}
			if e = rows.Err(); e != nil {
				t.Fatal(e)
			}
			rows.Close()
		}
		return out.String()
	}
	before := snapshot()
	model := &retiredModel{}
	server := httptest.NewTLSServer(httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, base, assistantSources{repo}, model, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: base}))
	defer server.Close()
	call := func(actor, method, path, body string, want int) {
		t.Helper()
		r, _ := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+actor)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", "https://campus.test")
		res, e := server.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, res.StatusCode, want, raw)
		}
	}
	for _, actor := range []string{"801", "802", "803"} {
		for _, path := range []string{"courses/nodes", "courses/presets/801", "courses/links/material/801", "teaching/drafts", "teaching/drafts/801", "teaching/drafts/801/generate", "teaching/drafts/801/publish"} {
			for _, method := range []string{"GET", "POST", "PUT", "DELETE"} {
				call(actor, method, "/api/v1/learning-workspace/"+path, `{}`, 404)
			}
		}
		call(actor, "POST", "/api/v1/conversations/1/messages", `{"client_message_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","content":"解释原式条件","personal":true,"context":{"id":"801","version":1}}`, 400)
	}
	if model.calls != 0 {
		t.Fatal("retired request dispatched model")
	}
	if snapshot() != before {
		t.Fatal("retired request mutated retained data")
	}
}
