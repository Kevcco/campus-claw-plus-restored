package classroommcp

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestToolProtocol(t *testing.T) {
	target := os.Getenv("MCP_TEST_TARGET")
	token := os.Getenv("MCP_TEST_TOKEN")
	if target == "" {
		var seed [32]byte
		if _, err := rand.Read(seed[:]); err != nil {
			t.Fatal(err)
		}
		token = hex.EncodeToString(seed[:])
		handler, err := NewServer(token)
		if err != nil {
			t.Fatal(err)
		}
		s := httptest.NewServer(handler)
		defer s.Close()
		target = s.URL
	} else if target != "http://mcp:8090" || !ValidToken(token) {
		t.Fatal("isolated MCP fixture required")
	}
	do := func(method, path, body, credential, origin string, expected int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(t.Context(), method, target+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json, text/event-stream")
		req.Header.Set("MCP-Protocol-Version", ProtocolVersion)
		if credential != "" {
			req.Header.Set("Authorization", "Bearer "+credential)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		reply, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer reply.Body.Close()
		raw, err := io.ReadAll(reply.Body)
		if err != nil || reply.StatusCode != expected {
			t.Fatalf("status %d, want %d, body %q", reply.StatusCode, expected, raw)
		}
		return raw
	}
	rpc := func(raw string) response {
		t.Helper()
		var out response
		payload := do("POST", "/mcp", raw, token, "", 200)
		if json.Unmarshal(payload, &out) != nil || out.JSONRPC != "2.0" {
			t.Fatalf("invalid JSON-RPC response: %s", payload)
		}
		return out
	}
	do("GET", "/health", "", "", "", 200)
	do("POST", "/mcp", `{"jsonrpc":"2.0","id":2,"method":"tools/list"}`, "", "", 401)
	do("POST", "/mcp", `{"jsonrpc":"2.0","id":2,"method":"tools/list"}`, token, "https://other.test", 403)
	do("GET", "/mcp", "", token, "", 405)
	do("POST", "/mcp?next=1", "{}", token, "", 404)
	do("POST", "/mcp", strings.Repeat(" ", 65537), token, "", 413)
	init := rpc(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}`)
	if init.Error != nil || string(init.ID) != "1" || !strings.Contains(string(init.Result), ProtocolVersion) {
		t.Fatal("failed initialization")
	}
	do("POST", "/mcp", `{"jsonrpc":"2.0","method":"notifications/initialized"}`, token, "", 202)
	list := rpc(`{"jsonrpc":"2.0","id":"list","method":"tools/list"}`)
	var found struct {
		Tools []ToolDescriptor `json:"tools"`
	}
	if list.Error != nil || string(list.ID) != `"list"` || json.Unmarshal(list.Result, &found) != nil ||
		len(found.Tools) != 1 || found.Tools[0].Name != ArithmeticTool {
		t.Fatal("incorrect tool catalogue")
	}
	for _, c := range []struct {
		Question, Text string
		Failed         bool
	}{
		{"-7 × 2 = -14", "这一步成立。", false},
		{"1 ÷ 2 = 2/4", "这一步成立。", false},
		{"08 + 1 = 9", "这一步成立。", false},
		{"7 - 1 = 8", "这一步两边不相等，请检查运算或符号。", false},
		{"5 / 0 = 1", "除数不能为零。", true},
		{"题干", "请填写一步整数算式，例如 2 + 3 = 5。", true},
	} {
		raw, _ := json.Marshal(c.Question)
		out := rpc(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"check_arithmetic_step","arguments":{"question":` + string(raw) + `}}}`)
		var result ToolResult
		if out.Error != nil || json.Unmarshal(out.Result, &result) != nil || result.IsError != c.Failed ||
			len(result.Content) != 1 || result.Content[0].Type != "text" || result.Content[0].Text != c.Text {
			t.Fatalf("%s: invalid tool result %s", c.Question, out.Result)
		}
	}
	for _, c := range []struct {
		Body string
		Code int
	}{
		{`{"jsonrpc":"2.0","id":1,"method":"missing"}`, -32601},
		{`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"other","arguments":{"question":"1+1=2"}}}`, -32602},
		{`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_arithmetic_step","arguments":{"question":"1+1=2","class_id":"1"}}}`, -32602},
		{`{"jsonrpc":"2.0","id":1,"id":2,"method":"tools/list"}`, -32600},
		{`[`, -32700},
	} {
		out := rpc(c.Body)
		if out.Error == nil || out.Error.Code != c.Code {
			t.Fatalf("RPC error %v, want %d", out.Error, c.Code)
		}
	}
}
