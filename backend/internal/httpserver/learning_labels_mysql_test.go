package httpserver_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func testLearningLabels(t *testing.T, base assistant.Store, accounts assistantAuthFixture, assignment string) {
	// 801 owns this assignment, 802 is another teacher in the same class.
	auth := assistantAuthFixture{}
	for id, person := range accounts {
		auth[id] = person
	}
	other := auth["801"]
	other.UserID = "802"
	other.SessionID = "00000000000000000000000000000322"
	auth["802"] = other
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, base, assistantSources{&mysqlstore.Store{DB: base.DB}}, &assistantModelFixture{}, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: base})
	call := func(actor, method, tail, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, "https://campus.test/api/v1/learning-workspace/assignment-labels/"+tail, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+actor)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://campus.test")
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, tail, res.Code, want, res.Body.String())
		}
		return res.Body.String()
	}
	if !strings.Contains(call("801", "GET", assignment, "", 200), `"subject":""`) {
		t.Fatal("missing unclassified subject")
	}
	for i := 0; i < 2; i++ {
		call("801", "PUT", assignment, `{"previous":"","subject":"数学"}`, 200)
	}
	call("801", "PUT", assignment, `{"previous":"","subject":"英语"}`, 409)
	call("801", "PUT", assignment, `{"previous":"数学","subject":"待归类"}`, 400)
	call("803", "PUT", assignment, `{"previous":"数学","subject":"语文"}`, 403)
	call("802", "GET", assignment, "", 404)
	call("801", "GET", "9223372036854775807", "", 404)
	path := assignment + "/rubrics/1"
	call("801", "PUT", path+"/2", `{"previous":"","topic":"化简"}`, 404)
	call("801", "PUT", path+"/1", `{"previous":"","topic":"分式化简"}`, 200)
	call("801", "PUT", path+"/1", `{"previous":"","topic":"计算"}`, 409)
	call("801", "PUT", assignment+"/rubrics/2/1", `{"previous":"","topic":"化简"}`, 404)
	if !strings.Contains(call("801", "GET", path, "", 200), "分式化简") {
		t.Fatal("missing persisted criterion topic")
	}
	call("801", "PUT", path+"/1", `{"previous":"分式化简","topic":""}`, 200)
	call("801", "PUT", path+"/1", `{"previous":"","topic":"分式"}`, 200)
	// Re-running the explicit installer must preserve marked records for restore.
	if err := base.Install(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(call("801", "GET", assignment, "", 200), "数学") {
		t.Fatal("installer lost subject")
	}
	if !strings.Contains(call("801", "GET", path, "", 200), "分式") {
		t.Fatal("installer lost topic")
	}
}
