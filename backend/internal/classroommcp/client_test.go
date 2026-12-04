package classroommcp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestPinnedClient(t *testing.T) {
	var key [32]byte
	if _, err := rand.Read(key[:]); err != nil {
		t.Fatal(err)
	}
	token := hex.EncodeToString(key[:])
	handler, err := NewServer(token)
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	var variant atomic.Value
	variant.Store("")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirected" {
			t.Error("followed a redirect")
			return
		}
		var msg request
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			t.Error(err)
			return
		}
		body, _ := json.Marshal(msg)
		r.Body.Close()
		r.Body = io.NopCloser(strings.NewReader(string(body)))
		if msg.Method == "tools/call" {
			calls.Add(1)
		}
		switch variant.Load() {
		case "redirect":
			http.Redirect(w, r, "/redirected", 307)
			return
		case "catalogue":
			if msg.Method == "tools/list" {
				bad := descriptor()
				bad.InputSchema = json.RawMessage(`{"type":"object"}`)
				send(w, msg.ID, map[string]any{"tools": []ToolDescriptor{bad}}, nil)
				return
			}
		case "oversize":
			if msg.Method == "tools/call" {
				send(w, msg.ID, ToolResult{Content: []Content{{Type: "text", Text: strings.Repeat("A", 8001)}}}, nil)
				return
			}
		case "slow":
			<-r.Context().Done()
			return
		}
		handler.ServeHTTP(w, r)
	}))
	defer server.Close()
	pin := netip.MustParseAddr("10.199.80.22")
	dial := (&net.Dialer{Timeout: time.Second}).DialContext
	pinned := func(ctx context.Context, network, address string) (net.Conn, error) {
		if network != "tcp" || address != "10.199.80.22:8090" {
			t.Error("incorrect bound address")
			return nil, ErrUnavailable
		}
		return dial(ctx, "tcp", server.Listener.Addr().String())
	}
	client := pinnedClient(token, pin, func(_ context.Context, network, name string) ([]netip.Addr, error) {
		if name != "mcp" || network != "ip4" {
			t.Error("attempted other destination")
		}
		return []netip.Addr{pin}, nil
	}, pinned)
	result, err := client.CheckStep(t.Context(), "3 × 8 = 24")
	if err != nil || len(result.Content) != 1 || result.Content[0].Text != "这一步成立。" || calls.Load() != 1 {
		t.Fatalf("authorized tool failed: %v, %v", result, err)
	}
	for _, mode := range []string{"redirect", "catalogue", "oversize"} {
		variant.Store(mode)
		before := calls.Load()
		if _, err = client.CheckStep(t.Context(), "1 + 1 = 2"); !errors.Is(err, ErrUnavailable) {
			t.Fatalf("%s did not fail closed: %v", mode, err)
		}
		if mode != "oversize" && before != calls.Load() {
			t.Fatalf("%s sent a question before validation", mode)
		}
	}
	variant.Store("slow")
	ctx, cancel := context.WithTimeout(t.Context(), 75*time.Millisecond)
	defer cancel()
	if _, err = client.CheckStep(ctx, "1 + 1 = 2"); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("deadline was not propagated: %v", err)
	}
	mismatch := pinnedClient(token, pin, func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{pin, netip.MustParseAddr("10.199.80.23")}, nil
	}, func(context.Context, string, string) (net.Conn, error) {
		t.Error("ambiguous DNS reached network dial")
		return nil, ErrUnavailable
	})
	if _, err = mismatch.CheckStep(t.Context(), "7-2=5"); !errors.Is(err, ErrUnavailable) {
		t.Fatal("ambiguous DNS passed")
	}
}

func TestStoppedToolService(t *testing.T) {
	if os.Getenv("MCP_EXPECT_OFFLINE") != "1" {
		t.Skip("isolated stopped-service fixture required")
	}
	client, err := NewClient(os.Getenv("MCP_TEST_TOKEN"), os.Getenv("MCP_TEST_IP"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := client.CheckStep(t.Context(), "6+1=7"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("stopped service did not fail closed: %v", err)
	}
}
