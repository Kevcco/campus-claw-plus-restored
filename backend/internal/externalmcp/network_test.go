package externalmcp

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

type peerConn struct {
	net.Conn
	peer   netip.Addr
	closed bool
}

func (c *peerConn) RemoteAddr() net.Addr {
	return net.TCPAddrFromAddrPort(netip.AddrPortFrom(c.peer, 443))
}
func (c *peerConn) Close() error { c.closed = true; return nil }
func TestEMCDNSAnswersRebindingAndConnectedPeer(t *testing.T) {
	u, _ := ParseURL("https://mcp.example.com/mcp")
	for _, mode := range []string{"mixed", "rebind", "wrong-peer", "valid"} {
		t.Run(mode, func(t *testing.T) {
			lookups, dials := 0, 0
			peer := &peerConn{peer: netip.MustParseAddr("8.8.8.8")}
			resolve := func(context.Context, string, string) ([]netip.Addr, error) {
				lookups++
				out := []netip.Addr{netip.MustParseAddr("8.8.8.8")}
				if mode == "mixed" || mode == "rebind" && lookups > 1 {
					out = append(out, netip.MustParseAddr("127.0.0.1"))
				}
				return out, nil
			}
			dial := func(_ context.Context, network, address string) (net.Conn, error) {
				dials++
				if network != "tcp" || address != "8.8.8.8:443" {
					t.Fatal("not pinned")
				}
				if mode == "wrong-peer" {
					peer.peer = netip.MustParseAddr("10.0.0.1")
				}
				return peer, nil
			}
			call := guardedDial(u, resolve, dial)
			_, e := call(context.Background(), "tcp", "mcp.example.com:443")
			if mode == "mixed" && (e == nil || dials != 0) {
				t.Fatal("mixed DNS dialed")
			}
			if mode == "wrong-peer" && (e == nil || !peer.closed) {
				t.Fatal("wrong connected peer accepted")
			}
			if mode == "valid" || mode == "rebind" {
				if e != nil {
					t.Fatal(e)
				}
			}
			if mode == "rebind" {
				_, e = call(context.Background(), "tcp", "mcp.example.com:443")
				if e == nil || dials != 1 {
					t.Fatal("rebound DNS dialed")
				}
			}
			if _, e = call(context.Background(), "tcp", "other.example.com:443"); e == nil {
				t.Fatal("host changed")
			}
		})
	}
}
func TestEMCTransportRejectsRedirectAndUntrustedTLS(t *testing.T) {
	u, _ := ParseURL("https://mcp.example.com/mcp")
	client := publicClient(u)
	tr := client.Transport.(*http.Transport)
	if tr.Proxy != nil || !tr.DisableKeepAlives || tr.TLSClientConfig.InsecureSkipVerify {
		t.Fatal("network bypass")
	}
	if !errors.Is(client.CheckRedirect(&http.Request{}, nil), ErrAddress) {
		t.Fatal("redirect allowed")
	}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { t.Error("untrusted TLS reached HTTP") }))
	defer server.Close()
	_, _, _, e := connect(context.Background(), server.URL, Credential{Mode: "none"}, &http.Client{})
	if e == nil {
		t.Fatal("untrusted certificate accepted")
	}
}
