package httpserver_test

import (
	"context"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// EL-01/02: real HTTPS/SQL, no supplier call. The separate live/browser pass
// checks teaching quality; this verifies persistence, roles, versions and loss.
func testAnswerEvidence(t *testing.T, repo assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	model := &recordedTutor{}
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, repo, assistantSources{&mysqlstore.Store{DB: repo.DB}}, model, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: repo})
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	call := func(actor, method, path string, body any, want int) []byte {
		t.Helper()
		raw, _ := json.Marshal(body)
		request, _ := http.NewRequest(method, server.URL+path, strings.NewReader(string(raw)))
		request.Header.Set("Authorization", "Bearer "+actor)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Origin", "https://campus.test")
		response, e := server.Client().Do(request)
		if e != nil {
			t.Fatal(e)
		}
		defer response.Body.Close()
		result, _ := io.ReadAll(response.Body)
		if response.StatusCode != want {
			t.Fatalf("evidence %s %s HTTP%d expected%d: %s", method, path, response.StatusCode, want, result)
		}
		return result
	}
	conversation, e := repo.Create(ctx, auth["class-teacher"])
	if e != nil {
		t.Fatal(e)
	}
	raw := call("class-teacher", "POST", "/api/v1/conversations/"+conversation+"/messages", map[string]any{"client_message_id": "evidence-teacher-001", "content": "问题", "personal": true}, 200)
	if !strings.Contains(string(raw), "event: done") {
		t.Fatal("answer incomplete", string(raw))
	}
	rows, e := repo.History(ctx, auth["class-teacher"], conversation, "0", 20)
	if e != nil || len(rows) != 1 {
		t.Fatal(e)
	}
	turn := rows[0].ID
	path := "/api/v1/learning-workspace/" + conversation + "/" + turn + "/evidence"
	var review assistant.EvidenceReview
	if e = json.Unmarshal(call("class-teacher", "GET", path+"-review", nil, 200), &review); e != nil || review.SemanticVerified || len(review.AnswerSHA) != 64 || review.SourceSHA == nil {
		t.Fatal("AR structural receipt invalid", e)
	}
	call("peer", "GET", path+"-review", nil, 404)
	call("outsider", "GET", path+"-review", nil, 404)
	call("class-teacher", "GET", path+"-review?user_id=2", nil, 400)
	call("class-teacher", "POST", path+"-review", nil, 404)
	var evidence assistant.AnswerEvidence
	if e = json.Unmarshal(call("class-teacher", "GET", path, nil, 200), &evidence); e != nil || len(evidence.Sources) != 1 || evidence.Sources[0].Text != assistantQuote || evidence.Sources[0].Citation == nil {
		t.Fatal("source not retained", e)
	}
	if len(model.inputs) != 1 || !strings.Contains(model.inputs[0].Sources[0], "[资料1]") {
		t.Fatal("model did not receive source number")
	}
	in := assistant.AnswerCorrection{AnswerSHA: evidence.AnswerSHA, Reason: "依据不能支持这个结论", Correction: "请根据原文重新解释", State: "pending"}
	call("class-teacher", "PUT", path, map[string]any{"answer_sha256": in.AnswerSHA, "reason": in.Reason, "correction": in.Correction, "state": in.State}, 400)
	invalid := in
	invalid.Version = 2147483648
	call("class-teacher", "PUT", path, invalid, 400)
	call("peer", "PUT", path, in, 403)
	call("peer", "GET", path, nil, 404)
	call("outsider", "GET", path, nil, 404)
	raw = call("class-teacher", "PUT", path, in, 200)
	if !strings.Contains(string(raw), `"version":1`) || !strings.Contains(string(raw), `"state":"pending"`) {
		t.Fatal("missing durable correction receipt")
	}
	call("class-teacher", "PUT", path, in, 409)
	in.Version = 1
	in.AnswerSHA = strings.Repeat("0", 64)
	call("class-teacher", "PUT", path, in, 409)
	in.AnswerSHA = evidence.AnswerSHA
	in.Correction = "核对条件后解释原文"
	call("class-teacher", "PUT", path, in, 200)
	if !strings.Contains(string(call("class-teacher", "GET", path, nil, 200)), `"version":2`) {
		t.Fatal("correction lost after reload")
	}
	studentConversation, e := repo.Create(ctx, auth["peer"])
	if e != nil {
		t.Fatal(e)
	}
	call("peer", "POST", "/api/v1/conversations/"+studentConversation+"/messages", map[string]any{"client_message_id": "evidence-student-001", "content": "通用问题", "personal": true}, 200)
	studentRows, e := repo.History(ctx, auth["peer"], studentConversation, "0", 20)
	if e != nil || len(studentRows) != 1 {
		t.Fatal(e)
	}
	studentPath := "/api/v1/learning-workspace/" + studentConversation + "/" + studentRows[0].ID + "/evidence"
	if !strings.Contains(string(call("peer", "GET", studentPath, nil, 200)), `"sources":[]`) {
		t.Fatal("general answer has fabricated sources")
	}
	call("class-teacher", "GET", studentPath, nil, 404)
	call("class-teacher", "PUT", studentPath, in, 404)
	if _, e = repo.DB.ExecContext(ctx, "UPDATE materials SET index_status='deleted' WHERE id=1"); e != nil {
		t.Fatal(e)
	}
	defer repo.DB.ExecContext(context.Background(), "UPDATE materials SET index_status='ready' WHERE id=1")
	hidden := string(call("class-teacher", "GET", path, nil, 200))
	if strings.Contains(hidden, assistantQuote) || !strings.Contains(hidden, `"unavailable":true`) {
		t.Fatal("revoked source leaked", hidden)
	}
	if _, e = repo.DB.ExecContext(ctx, "UPDATE class_memberships SET active=FALSE WHERE user_id=3 AND class_id=1"); e != nil {
		t.Fatal(e)
	}
	defer repo.DB.ExecContext(context.Background(), "UPDATE class_memberships SET active=TRUE WHERE user_id=3 AND class_id=1")
	call("class-teacher", "GET", path, nil, 404)
	call("class-teacher", "PUT", path, in, 404)
}
