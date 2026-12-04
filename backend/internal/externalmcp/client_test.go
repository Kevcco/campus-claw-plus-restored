package externalmcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestEMCNetworkBoundary(t *testing.T) {
	for _, raw := range []string{"http://example.com/mcp", "https://127.0.0.1/mcp", "https://[::1]/mcp", "https://example.com:80/mcp", "https://user:pass@example.com/mcp", "https://example.com/mcp?key=secret", "https://example.com/mcp#secret", "https://host.local/mcp", "https://example..com/mcp", "https://localhost/mcp"} {
		if _, e := ParseURL(raw); e == nil {
			t.Errorf("accepted %s", raw)
		}
	}
	if _, e := ParseURL("https://tools.example.com/mcp"); e != nil {
		t.Fatal(e)
	}
	for _, s := range []string{"127.0.0.1", "10.1.1.1", "172.16.0.1", "192.168.0.1", "169.254.169.254", "100.100.100.200", "198.18.0.1", "0.0.0.0", "224.0.0.1", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:0a00:0001::1", "2001:db8::1"} {
		if publicIP(netip.MustParseAddr(s)) {
			t.Errorf("public %s", s)
		}
	}
	for _, s := range []string{"8.8.8.8", "2606:4700:4700::1111"} {
		if !publicIP(netip.MustParseAddr(s)) {
			t.Errorf("blocked %s", s)
		}
	}
}
func TestEMCAuthenticationBoundary(t *testing.T) {
	for _, c := range []Credential{{"none", "", ""}, {"bearer", "", "test-token"}, {"api_key", "X-Api-Key", "test-token"}} {
		if !c.Valid() {
			t.Fatal("valid rejected")
		}
	}
	for _, c := range []Credential{{"none", "", "token"}, {"api_key", "Cookie", "value"}, {"api_key", "Host", "value"}, {"api_key", "Proxy-Authorization", "value"}, {"bearer", "", "value\r\nX:bad"}} {
		if c.Valid() {
			t.Fatal("unsafe credential accepted")
		}
	}
}
func TestEMCSchemaConstraints(t *testing.T) {
	raw := []byte(`{"type":"object","properties":{"q":{"type":"string","minLength":1,"maxLength":3},"n":{"type":"integer","minimum":0,"maximum":10}},"required":["q"],"additionalProperties":false}`)
	if !validSchema(raw) || !validArguments(raw, map[string]any{"q": "中文", "n": float64(2)}) {
		t.Fatal("valid rejected")
	}
	for _, args := range []map[string]any{{"q": ""}, {"q": "long"}, {"q": "ok", "n": 1.5}, {"q": "ok", "x": true}, {"q": "ok", "n": float64(11)}, {}} {
		if validArguments(raw, args) {
			t.Fatal("invalid accepted", args)
		}
	}
	for _, s := range []string{`{"type":"object","$ref":"https://evil"}`, `{"type":"object","additionalProperties":true}`, `{"type":"object","properties":{"a":{"type":"string","pattern":".*"}}}`, `{"type":"object","required":["missing"]}`} {
		if validSchema([]byte(s)) {
			t.Fatal("unsupported schema accepted")
		}
	}
}
func TestEMCHandshakeJSONAndSSE(t *testing.T) {
	for _, credential := range []Credential{{Mode: "none"}, {Mode: "bearer", Secret: "test-token"}, {Mode: "api_key", Header: "X-Api-Key", Secret: "test-token"}} {
		for _, sse := range []bool{false, true} {
			t.Run(credential.Mode+fmt.Sprint(sse), func(t *testing.T) {
				calls := 0
				server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if credential.Mode == "bearer" && r.Header.Get("Authorization") != "Bearer test-token" || credential.Mode == "api_key" && r.Header.Get("X-Api-Key") != "test-token" || credential.Mode == "none" && (r.Header.Get("Authorization") != "" || r.Header.Get("X-Api-Key") != "") {
						t.Error("missing auth")
					}
					var req struct {
						ID     int    `json:"id"`
						Method string `json:"method"`
					}
					json.NewDecoder(r.Body).Decode(&req)
					calls++
					if req.Method == "notifications/initialized" {
						w.WriteHeader(202)
						return
					}
					var result any
					switch req.Method {
					case "initialize":
						w.Header().Set("Mcp-Session-Id", "opaque-session")
						result = map[string]any{"protocolVersion": Protocol, "capabilities": map[string]any{"tools": struct{}{}}}
					case "tools/list":
						if r.Header.Get("Mcp-Session-Id") != "opaque-session" {
							t.Error("missing session")
						}
						result = map[string]any{"tools": []any{map[string]any{"name": "read", "description": "read only", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"q": map[string]string{"type": "string"}}}, "annotations": map[string]bool{"readOnlyHint": true}}, map[string]any{"name": "write", "inputSchema": map[string]string{"type": "object"}}}}
					case "tools/call":
						result = map[string]any{"content": []any{map[string]string{"type": "text", "text": "result"}}}
					}
					reply, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": result})
					if sse {
						w.Header().Set("Content-Type", "text/event-stream")
						fmt.Fprintf(w, ": heartbeat\n\nid: primer\ndata:\n\ndata: %s\n\n", reply)
					} else {
						w.Header().Set("Content-Type", "application/json")
						w.Write(reply)
					}
				}))
				defer server.Close()
				s, tools, d, e := connect(context.Background(), server.URL, credential, server.Client())
				if e != nil || len(tools) != 1 || len(d) != 64 {
					t.Fatal(e, tools, d)
				}
				answer, e := s.Call(context.Background(), tools[0], map[string]any{"q": "question"})
				if e != nil || answer != "result" || calls != 4 {
					t.Fatal(e, answer, calls)
				}
			})
		}
	}
}
func TestEMCNoRawServerErrors(t *testing.T) {
	for _, status := range []int{401, 403, 500, 302} {
		server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			fmt.Fprint(w, "private-token-do-not-reflect")
		}))
		_, _, _, e := connect(context.Background(), server.URL, Credential{Mode: "none"}, server.Client())
		server.Close()
		if e == nil || strings.Contains(e.Error(), "private-token") {
			t.Fatal(e)
		}
	}
}

func TestEMCRejectDuplicateReplyKeys(t *testing.T) {
	var result any
	for _, raw := range []string{`{"jsonrpc":"2.0","id":1,"id":1,"result":{}}`, `{"jsonrpc":"2.0","id":1,"result":{"tools":[],"tools":[]}}`} {
		if decodeReply([]byte(raw), 1, &result) == nil {
			t.Fatal("duplicate accepted")
		}
	}
}
