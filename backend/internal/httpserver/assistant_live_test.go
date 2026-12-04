package httpserver_test

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

const completeQuestion = "完整生成 请用一句话说明校历测试日"
const cancelQuestion = "中途取消 请逐条列出至少一百项校历检查并解释每项"

func testAssistantLive(t *testing.T, ctx context.Context, db *sql.DB, repo assistant.Store, auth assistantAuthFixture) {
	source := "合成校历：测试日为周三。完整生成 请用一句话说明校历测试日。中途取消 请逐条列出至少一百项校历检查并解释每项。检查范围包括教室、课表、签到和器材。"
	if _, err := db.ExecContext(ctx, "UPDATE materials SET body=?,raw_bytes=?,size_bytes=? WHERE id=1", source, source, len(source)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, "UPDATE material_chunks SET quote=?,char_end=? WHERE id=1", source, len([]rune(source))); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.ReadSemantic(os.LookupEnv)
	if err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	handler := httpserver.AssistantHandler(log, auth, repo, &mysqlstore.Store{DB: db}, assistant.NewGateway(cfg), "https://campus.test", http.NotFoundHandler())
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	request := func(method, path string, body any, status int) *http.Response {
		t.Helper()
		var content io.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			content = strings.NewReader(string(raw))
		}
		req, err := http.NewRequestWithContext(ctx, method, server.URL+path, content)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer owner")
		resp, err := server.Client().Do(req)
		if err != nil {
			t.Fatal("isolated HTTPS request failed")
		}
		if resp.StatusCode != status {
			resp.Body.Close()
			t.Fatalf("HTTPS status %d, expected %d", resp.StatusCode, status)
		}
		return resp
	}
	decode := func(resp *http.Response, target any) {
		t.Helper()
		defer resp.Body.Close()
		if err := json.NewDecoder(resp.Body).Decode(target); err != nil {
			t.Fatal("invalid HTTPS response")
		}
	}
	const base = "/api/v1/conversations"
	var created struct {
		Conversation string `json:"conversation_id"`
	}
	decode(request(http.MethodPost, base, nil, 201), &created)
	if created.Conversation == "" {
		t.Fatal("missing conversation")
	}
	path := base + "/" + created.Conversation
	for _, caseInfo := range []struct {
		name, question string
		cancel         bool
	}{
		{"complete", completeQuestion, false}, {"cancel", cancelQuestion, true},
	} {
		resp := request(http.MethodPost, path+"/messages", map[string]string{
			"client_message_id": "assistant-live-" + caseInfo.name, "content": caseInfo.question}, 200)
		defer resp.Body.Close()
		if resp.TLS == nil || !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/event-stream") {
			t.Fatal("expected trusted HTTPS stream")
		}
		var current struct {
			Turn      string `json:"turn_id"`
			Seq       int    `json:"seq"`
			Code      string `json:"code"`
			Citations []struct {
				Quote string `json:"quote"`
			} `json:"citations"`
			Usage *assistant.Usage `json:"usage"`
		}
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 4096), 256<<10)
		kind, turnID, terminal := "", "", ""
		var usage *assistant.Usage
		frames := 0
		cancellationSent := false
		for scanner.Scan() {
			line := scanner.Text()
			if strings.HasPrefix(line, "event: ") {
				kind = strings.TrimPrefix(line, "event: ")
				continue
			}
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			if terminal != "" {
				t.Fatal("event delivered after terminal")
			}
			current.Turn, current.Seq, current.Code, current.Citations, current.Usage = "", 0, "", nil, nil
			if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &current) != nil {
				t.Fatal("invalid stream event")
			}
			switch kind {
			case "meta":
				if turnID != "" || current.Turn == "" || len(current.Citations) != 1 || current.Citations[0].Quote != source {
					t.Fatal("invalid source or turn association")
				}
				turnID = current.Turn
			case "token":
				frames++
				if turnID == "" || current.Turn != turnID || current.Seq != frames {
					t.Fatal("invalid token order")
				}
				if caseInfo.cancel && !cancellationSent {
					canceled := request(http.MethodPost, path+"/turns/"+turnID+"/cancel", nil, 202)
					canceled.Body.Close()
					cancellationSent = true
				}
			case "done":
				terminal = "done"
				usage = current.Usage
			case "error":
				terminal = current.Code
			default:
				t.Fatal("unexpected stream event")
			}
		}
		resp.Body.Close()
		if err := scanner.Err(); err != nil && !errors.Is(err, context.Canceled) {
			t.Fatal("stream read failed")
		}
		if frames == 0 || turnID == "" {
			t.Fatalf("%s: no provider tokens; terminal %s", caseInfo.name, terminal)
		}
		var persisted assistant.Turn
		decode(request(http.MethodGet, path+"/turns/"+turnID, nil, 200), &persisted)
		if persisted.Text == "" || persisted.LastSeq < frames {
			t.Fatal("persisted token sequence missing")
		}
		if caseInfo.cancel {
			if !cancellationSent || terminal != "CANCELLED" || persisted.Status != "cancelled" {
				t.Fatalf("cancel outcome %s/%s", terminal, persisted.Status)
			}
		} else if terminal != "done" || usage == nil || usage.Input < 1 || usage.Output < 1 || persisted.Status != "completed" {
			t.Fatalf("completion outcome %s/%s", terminal, persisted.Status)
		}
		receipt, _ := json.Marshal(map[string]any{"case": caseInfo.name, "turn_id": turnID,
			"frames": frames, "terminal": terminal, "status": persisted.Status, "usage": usage})
		fmt.Println("assistant-live", string(receipt))
	}
}
