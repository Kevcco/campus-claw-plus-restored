package httpserver_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func testSelectedSources(t *testing.T, repo assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	model := &recordedTutor{}
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, repo, assistantSources{&mysqlstore.Store{DB: repo.DB}}, model, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: repo})
	newChat := func(actor string) string {
		t.Helper()
		id, err := repo.Create(ctx, auth[actor])
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	choose := func(kind, id string) classscope.Reference { return classscope.Reference{Kind: kind, ID: id} }
	post := func(actor, chat, key string, refs []classscope.Reference, want int) string {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"client_message_id": key, "content": "问题，比较一下蒸腾记录。", "personal": true, "sources": refs})
		req := httptest.NewRequest("POST", "/api/v1/conversations/"+chat+"/messages", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+actor)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		calls := len(model.inputs)
		handler.ServeHTTP(res, req)
		if res.Code != want || want == 200 && !strings.Contains(res.Body.String(), "event: done") || want != 200 && len(model.inputs) != calls {
			t.Fatalf("selected sources HTTP %d expected %d, model calls %d -> %d: %s", res.Code, want, calls, len(model.inputs), res.Body.String())
		}
		return res.Body.String()
	}
	insert := func(query string, args ...any) string {
		t.Helper()
		res, err := repo.DB.ExecContext(ctx, query, args...)
		if err != nil {
			t.Fatal(err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return strconv.FormatInt(id, 10)
	}
	doc := insert(`INSERT INTO documents(class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,body,attempts,created_at,updated_at)
		VALUES(1,3,'文档演示','docx',1,'ready','x',UNHEX(SHA2('x',256)),1,'文档片段标记',1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`)
	unready := insert(`INSERT INTO documents(class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,created_at,updated_at)
		VALUES(1,3,'排队文档','pdf',1,'queued','x',UNHEX(SHA2('x',256)),1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`)
	pending := insert(`INSERT INTO materials(class_id,created_by,title,version,index_status,raw_bytes,size_bytes,body,created_at)
		VALUES(1,3,'待索引资料',1,'pending','x',1,'教师可见原文',UTC_TIMESTAMP(3))`)
	const marker = "蒸腾记录：私人观测标记"
	file, err := repo.SavePersonalMaterial(ctx, auth["peer"], "私人观测.md", "文件开头不应全部发送"+strings.Repeat("无", 1600)+marker)
	if err != nil {
		t.Fatal(err)
	}
	personal, material, document := choose("personal", file.ID), choose("text", "1"), choose("document", doc)
	chat := newChat("peer")
	refs := []classscope.Reference{material, personal, document}
	const key = "selected-sources-01"
	post("peer", chat, key, refs, 200)
	input := model.inputs[len(model.inputs)-1]
	if input.Purpose != "personal-tutor" || len(input.Sources) != 1 {
		t.Fatal("wrong model request", input)
	}
	var packet struct {
		Files    map[string]string `json:"files"`
		Excerpts []string          `json:"class_excerpts"`
	}
	if json.Unmarshal([]byte(input.Sources[0]), &packet) != nil || len(packet.Excerpts) != 2 || !strings.Contains(packet.Excerpts[0], assistantQuote) || !strings.Contains(packet.Excerpts[1], "文档片段标记") || len(packet.Files) != 1 || !strings.Contains(packet.Files["个人笔记 资料2"], marker) || strings.Contains(input.Sources[0], "文件开头不应全部发送") {
		t.Fatal("selected data or bounds wrong", input.Sources)
	}
	history, err := repo.History(ctx, auth["peer"], chat, "0", 1)
	if err != nil || len(history) != 1 {
		t.Fatal("missing turn", err)
	}
	evidence, err := repo.Evidence(ctx, auth["peer"], chat, history[0].ID)
	if err != nil || evidence == nil || len(evidence.Sources) != 3 || evidence.Sources[0].SourceID != "1" || evidence.Sources[1].SourceID != file.ID || evidence.Sources[2].Document == nil {
		t.Fatal("evidence not bound to selected sources", err)
	}
	if old := post("peer", chat, key, refs, 409); !strings.Contains(old, "TURN_EXISTS") {
		t.Fatal(old)
	}
	if conflict := post("peer", chat, key, refs[:1], 409); !strings.Contains(conflict, "IDEMPOTENCY_CONFLICT") {
		t.Fatal(conflict)
	}
	post("peer", chat, "selected-sources-02", refs[:1], 200)
	if body := model.inputs[len(model.inputs)-1].Sources[0]; strings.Contains(body, marker) || strings.Contains(body, "文档片段标记") {
		t.Fatal("deselected material still in model input")
	}
	for i, ref := range []classscope.Reference{choose("text", "2"), choose("text", pending), choose("document", unready), choose("personal", "9223372036854775807")} {
		post("peer", chat, fmt.Sprintf("selected-denied-%03d", i), []classscope.Reference{material, ref}, 404)
	}
	post("file-peer", newChat("file-peer"), "selected-sources-peer", []classscope.Reference{personal}, 404)
	teacher := newChat("class-teacher")
	post("class-teacher", teacher, "selected-sources-tutor", []classscope.Reference{personal}, 404)
	post("class-teacher", teacher, "selected-pending-text", []classscope.Reference{choose("text", pending)}, 200)
	post("peer", newChat("peer"), "selected-sources-newchat", []classscope.Reference{personal}, 200)
	if latest := model.inputs[len(model.inputs)-1].Sources[0]; !strings.Contains(latest, marker) || strings.Contains(latest, assistantQuote) {
		t.Fatal("cross-chat selected scope incorrect")
	}
	post("peer", chat, "selected-source-dupe", []classscope.Reference{material, material}, 400)
	post("peer", chat, "selected-source-invalid", []classscope.Reference{choose("unknown", "1")}, 400)
}
