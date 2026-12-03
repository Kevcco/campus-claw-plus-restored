package httpserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func testAgentWorkspace(t *testing.T, s assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	p := auth["peer"]
	peer := auth["class-teacher"]
	other := auth["outsider"]
	vault, e := externalmcp.NewVault(bytes.Repeat([]byte{17}, 32))
	if e != nil {
		t.Fatal(e)
	}
	input := assistant.ExternalConnectionInput{ID: strings.Repeat("b", 32), Name: "外部检索", Endpoint: "https://example.com/mcp", Credential: &externalmcp.Credential{Mode: "bearer", Secret: "fixture-only-private-value"}}
	c, e := s.SaveConnection(ctx, p, input, vault)
	if e != nil {
		t.Fatal(e)
	}
	var cipher []byte
	if e = s.DB.QueryRowContext(ctx, `SELECT credential FROM assistant_external_connections WHERE user_id=? AND class_id=? AND connection_id=?`, p.UserID, p.ClassID, c.ID).Scan(&cipher); e != nil || bytes.Contains(cipher, []byte(input.Credential.Secret)) {
		t.Fatal("credential not encrypted", e)
	}
	for _, actor := range []identity.Principal{peer, other} {
		if _, _, e = s.Connection(ctx, actor, c.ID, vault); !errors.Is(e, identity.ErrNotFound) {
			t.Fatal("cross owner", e)
		}
	}
	raw, _ := json.Marshal(c)
	if bytes.Contains(raw, []byte(input.Credential.Secret)) {
		t.Fatal("credential leaked")
	}
	input.Version = c.Version
	input.Endpoint = "https://changed.example.com/mcp"
	input.Credential = nil
	if _, e = s.SaveConnection(ctx, p, input, vault); !errors.Is(e, identity.ErrInvalid) {
		t.Fatal("credential moved to another endpoint", e)
	}
	tool := externalmcp.Tool{Name: "lookup", Description: "查询", InputSchema: json.RawMessage(`{"type":"object","properties":{"q":{"type":"string"}},"required":["q"]}`)}
	tool.Annotations.ReadOnly = true
	if e = s.ConnectionTestResult(ctx, p, c, []externalmcp.Tool{tool}, strings.Repeat("c", 64), nil); e != nil {
		t.Fatal(e)
	}
	c, _, e = s.Connection(ctx, p, c.ID, vault)
	if e != nil {
		t.Fatal(e)
	}
	if e = s.SelectConnectionTools(ctx, p, c, []string{"lookup"}, true, false); e != nil {
		t.Fatal(e)
	}
	c, _, e = s.Connection(ctx, p, c.ID, vault)
	if e != nil {
		t.Fatal(e)
	}
	conv, e := s.Create(ctx, p)
	if e != nil {
		t.Fatal(e)
	}
	args := map[string]any{"q": "单位换算"}
	allowed, e := s.RequireConsent(ctx, p, conv, c, "lookup", args)
	if e != nil || allowed {
		t.Fatal("no first-use confirmation", e)
	}
	consents, e := s.Consents(ctx, p, conv)
	if e != nil || len(consents) != 1 {
		t.Fatal("missing pending consent", e)
	}
	in := consents[0]
	in.Approved = true
	if e = s.ApproveConsent(ctx, peer, conv, in); e == nil {
		t.Fatal("peer approved")
	}
	if e = s.ApproveConsent(ctx, p, conv, in); e != nil {
		t.Fatal(e)
	}
	allowed, e = s.RequireConsent(ctx, p, conv, c, "lookup", args)
	if e != nil || !allowed {
		t.Fatal("approval lost", e)
	}
	allowed, e = s.RequireConsent(ctx, p, conv, c, "lookup", map[string]any{"q": "另一问题"})
	if e != nil || allowed {
		t.Fatal("scope expanded", e)
	}
	turn, _, e := s.Begin(ctx, p, conv, "agent-step-fixture", "过程", true)
	if e != nil {
		t.Fatal(e)
	}
	step := assistant.AgentStep{Number: 1, Kind: "tool", Name: "lookup"}
	if e = s.StartStep(ctx, p, turn, step); e != nil {
		t.Fatal(e)
	}
	if e = s.StartStep(ctx, p, turn, step); e == nil {
		t.Fatal("duplicate dispatch allowed")
	}
	if e = s.StartStep(ctx, peer, turn, assistant.AgentStep{Number: 2, Kind: "tool", Name: "lookup"}); e == nil {
		t.Fatal("cross owner step")
	}
	if e = s.FinishStep(ctx, turn.ID, 1, "completed", "成功", time.Second); e != nil {
		t.Fatal(e)
	}
	if e = s.StartStep(ctx, p, turn, assistant.AgentStep{Number: 2, Kind: "model", Name: "下一步"}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.End(ctx, turn.ID, "STREAM_INTERRUPTED"); e != nil {
		t.Fatal(e)
	}
	steps, e := s.Steps(ctx, p, conv, turn.ID)
	if e != nil || len(steps) != 2 || steps[0].State != "completed" || steps[1].State != "interrupted" {
		t.Fatal("recovery state", steps, e)
	}
	if _, e = s.Steps(ctx, peer, conv, turn.ID); e == nil {
		t.Fatal("peer read trace")
	}
	if e = s.ConnectionTestResult(ctx, p, c, []externalmcp.Tool{tool}, strings.Repeat("d", 64), nil); e != nil {
		t.Fatal(e)
	}
	c, _, e = s.Connection(ctx, p, c.ID, vault)
	if e != nil || c.Enabled || c.State != "catalogue_changed" || len(c.Selected) != 0 {
		t.Fatal("catalogue change not revoked", e)
	}
	consents, e = s.Consents(ctx, p, conv)
	if e != nil || len(consents) != 0 {
		t.Fatal("stale consent visible", e)
	}
	if e = s.ApproveConsent(ctx, p, conv, in); e == nil {
		t.Fatal("stale consent reused")
	}
	if e = s.Remember(ctx, p, "分式测试", "对话 · "+conv, "我不会分式"); e != nil {
		t.Fatal(e)
	}
	if e = s.CorrectNote(ctx, p, "分式测试", "分母通分", "只是不熟悉异分母通分", 0, false); e != nil {
		t.Fatal(e)
	}
	if e = s.CorrectNote(ctx, peer, "分式测试", "分母通分", "跨用户", 0, false); e == nil {
		t.Fatal("peer correction")
	}
	notes, e := s.Notes(ctx, p, false)
	if e != nil {
		t.Fatal(e)
	}
	found := false
	for _, n := range notes {
		if n.OriginalTopic == "分式测试" {
			found = n.Confirmed && n.CorrectionVersion == 1 && n.Topic == "分母通分"
		}
	}
	if !found {
		t.Fatal("correction missing")
	}
	if e = s.Forget(ctx, p, "分式测试"); e != nil {
		t.Fatal(e)
	}
	if e = s.Remember(ctx, p, "分式测试", "后续误推测", "不应复活"); e != nil {
		t.Fatal(e)
	}
	notes, e = s.Notes(ctx, p, false)
	if e != nil {
		t.Fatal(e)
	}
	for _, n := range notes {
		if n.Topic == "分式测试" || n.OriginalTopic == "分式测试" {
			t.Fatal("forgotten memory revived")
		}
	}
	// Keep ciphertext and durable steps for the full database restore comparison.
	t.Run("bounded actual phases direct multiple repeated revoked", func(t *testing.T) { testAgentPhases(t, s, auth) })
}

type phaseStream struct {
	text string
	sent bool
}

func (s *phaseStream) Next(context.Context) (assistant.Event, error) {
	if !s.sent {
		s.sent = true
		return assistant.Event{Kind: "token", Text: s.text}, nil
	}
	return assistant.Event{Kind: "done"}, nil
}
func (s *phaseStream) Close() error { return nil }

type phaseModel struct {
	inputs   []assistant.Input
	caseName string
	plans    int
}

func (m *phaseModel) Open(_ context.Context, in assistant.Input) (assistant.Stream, error) {
	m.inputs = append(m.inputs, in)
	if m.caseName == "unknown" {
		return nil, errors.New("provider receipt unknown")
	}
	text := "已根据实际工具结果回答"
	if in.Purpose == "personal-tool-choice" {
		m.plans++
		tool := "核对算式"
		expr := fmt.Sprintf("%d+1=%d", m.plans, m.plans+1)
		if m.caseName == "direct" || m.caseName == "invalid_skill_memory" || m.caseName == "assistant_error_memory" || m.caseName == "multiple" && m.plans > 2 {
			tool = ""
		}
		if m.caseName == "repeated" {
			expr = "1+1=2"
		}
		b, _ := json.Marshal(map[string]any{"tool": tool, "arguments": map[string]any{"question": expr}, "title": "计算练习", "topic": "", "evidence": "", "skills": []string{}})
		if m.caseName == "invalid_skill_memory" {
			b, _ = json.Marshal(map[string]any{"tool": "", "arguments": map[string]any{}, "title": "面积单位换算", "topic": "面积单位换算回归", "evidence": "我不会面积单位换算", "skills": []string{"S2", "unowned-skill", "S2"}})
		}
		if m.caseName == "assistant_error_memory" {
			b, _ = json.Marshal(map[string]any{"tool": "", "arguments": map[string]any{}, "title": "核对助手比例尺", "topic": "不得误记模型错误", "evidence": "比例尺写成1:100", "skills": []string{}})
		}
		text = string(b)
	}
	return &phaseStream{text: text}, nil
}

type phaseTool struct {
	calls  int
	failed bool
	after  func()
}

func (t *phaseTool) CheckStep(_ context.Context, _ string) (classroommcp.ToolResult, error) {
	t.calls++
	if t.after != nil {
		t.after()
	}
	return classroommcp.ToolResult{IsError: t.failed, Content: []classroommcp.Content{{Type: "text", Text: "算式正确"}}}, nil
}
func testAgentPhases(t *testing.T, s assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	p := auth["peer"]
	profile, e := s.Profile(ctx, p)
	if e != nil {
		t.Fatal(e)
	}
	profile.Tools = []assistant.PersonalItem{{Name: "核对算式", Value: "check-arithmetic-step", Enabled: true}}
	if _, e = s.SaveProfile(ctx, p, profile); e != nil {
		t.Fatal(e)
	}
	for _, caseName := range []string{"direct", "invalid_skill_memory", "assistant_error_memory", "multiple", "limit", "repeated", "tool_error", "revoked", "cancelled", "unknown"} {
		t.Run(caseName, func(t *testing.T) {
			m := &phaseModel{caseName: caseName}
			tool := &phaseTool{failed: caseName == "tool_error"}
			if caseName == "revoked" {
				tool.after = func() {
					if _, e := s.DB.ExecContext(ctx, "UPDATE sessions SET revoked=TRUE WHERE id=?", p.SessionID); e != nil {
						t.Fatal(e)
					}
				}
				defer s.DB.ExecContext(ctx, "UPDATE sessions SET revoked=FALSE WHERE id=?", p.SessionID)
			}
			ws := &httpserver.Workspace{Store: s, Planner: m, Tool: tool, ToolClass: p.ClassID}
			handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, s, assistantSources{&mysqlstore.Store{DB: s.DB}}, m, "https://campus.test", http.NotFoundHandler(), ws)
			server := httptest.NewTLSServer(handler)
			defer server.Close()
			conv, e := s.Create(ctx, p)
			if e != nil {
				t.Fatal(e)
			}
			if caseName == "cancelled" {
				tool.after = func() {
					var id string
					if e := s.DB.QueryRowContext(ctx, "SELECT id FROM assistant_turns WHERE conversation_id=?", conv).Scan(&id); e != nil {
						t.Fatal(e)
					}
					if ok, e := s.Cancel(ctx, p, conv, id); e != nil || !ok {
						t.Fatal("cancellation failed", e)
					}
				}
			}
			body := `{"client_message_id":"agent-phase-message-` + caseName + `","content":"请核对几个算式","personal":true}`
			if caseName == "invalid_skill_memory" {
				body = `{"client_message_id":"agent-phase-memory-invalid-skill","content":"我不会面积单位换算，请记住","personal":true}`
			}
			if caseName == "assistant_error_memory" {
				body = `{"client_message_id":"agent-phase-memory-assistant-error","content":"你刚才说地图上1厘米代表实际100米，比例尺写成1:100。请重新核对。","personal":true}`
			}
			req, e := http.NewRequest("POST", server.URL+"/api/v1/conversations/"+conv+"/messages", strings.NewReader(body))
			if e != nil {
				t.Fatal(e)
			}
			req.Header.Set("Authorization", "Bearer peer")
			req.Header.Set("Content-Type", "application/json")
			res, e := server.Client().Do(req)
			if e != nil {
				t.Fatal(e)
			}
			raw, _ := io.ReadAll(res.Body)
			res.Body.Close()
			if res.StatusCode != 200 {
				t.Fatalf("status %d %s", res.StatusCode, raw)
			}
			wantCalls := map[string]int{"direct": 0, "multiple": 2, "limit": 6, "repeated": 1, "tool_error": 1, "revoked": 1, "cancelled": 1, "unknown": 0}[caseName]
			wantModels := map[string]int{"direct": 2, "multiple": 4, "limit": 7, "repeated": 3, "tool_error": 2, "revoked": 1, "cancelled": 1, "unknown": 1}[caseName]
			if caseName == "invalid_skill_memory" || caseName == "assistant_error_memory" {
				wantModels = 2
			}
			if tool.calls != wantCalls || len(m.inputs) != wantModels {
				t.Fatalf("%s got tools=%d models=%d response=%s", caseName, tool.calls, len(m.inputs), raw)
			}
			if caseName == "tool_error" && !strings.Contains(strings.Join(m.inputs[len(m.inputs)-1].Sources, ""), "工具未能完成") {
				t.Fatal("tool isError credited as success")
			}
			seen := map[string]bool{}
			for _, in := range m.inputs {
				if seen[in.Attempt] {
					t.Fatal("attempt reused")
				}
				seen[in.Attempt] = true
			}
			if caseName != "revoked" && caseName != "cancelled" && caseName != "unknown" && !strings.Contains(string(raw), "event: done") {
				t.Fatal("no final answer", string(raw))
			}
			if caseName == "invalid_skill_memory" {
				notes, err := s.Notes(ctx, p, false)
				found := false
				for _, n := range notes {
					found = found || n.Topic == "面积单位换算回归" && n.Evidence == "我不会面积单位换算" && strings.HasPrefix(n.Source, "对话 · "+conv+" / 消息 ")
				}
				if err != nil || !found || !strings.Contains(strings.Join(m.inputs[len(m.inputs)-1].Sources, ""), "系统保存回执") {
					t.Fatal("invalid skill selection lost durable memory or save receipt", err)
				}
			}
			if caseName == "assistant_error_memory" {
				notes, err := s.Notes(ctx, p, false)
				if err != nil {
					t.Fatal(err)
				}
				for _, n := range notes {
					if n.Topic == "不得误记模型错误" {
						t.Fatal("assistant mistake became learner memory")
					}
				}
				observation := strings.Join(m.inputs[len(m.inputs)-1].Sources, "")
				if strings.Contains(observation, "系统保存回执") || !strings.Contains(observation, "未保存新的学习记忆") {
					t.Fatal("missing truthful rejected-memory observation")
				}
			}
			if caseName == "cancelled" || caseName == "unknown" {
				replay, _ := http.NewRequest("POST", server.URL+"/api/v1/conversations/"+conv+"/messages", strings.NewReader(body))
				replay.Header.Set("Authorization", "Bearer peer")
				replay.Header.Set("Content-Type", "application/json")
				again, e := server.Client().Do(replay)
				if e != nil {
					t.Fatal(e)
				}
				io.Copy(io.Discard, again.Body)
				again.Body.Close()
				if len(m.inputs) != wantModels || tool.calls != wantCalls {
					t.Fatal("cancelled or unknown attempt resent")
				}
			}
		})
	}
}
