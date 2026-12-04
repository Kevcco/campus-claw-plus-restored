// Package externalmcp is deliberately separate from classroom private-network tools.
package externalmcp

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
)

var (
	ErrAddress   = errors.New("external MCP address rejected")
	ErrAuth      = errors.New("external MCP authentication failed")
	ErrNetwork   = errors.New("external MCP unavailable")
	ErrProtocol  = errors.New("external MCP protocol unsupported")
	ErrArguments = errors.New("external MCP arguments rejected")
	ErrChanged   = errors.New("external MCP catalogue changed")
	namePattern  = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,64}$`)
	hostPattern  = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$`)
)

const Protocol = "2025-11-25"
const maxBody = 65536

type Credential struct {
	Mode   string `json:"mode"`
	Header string `json:"header"`
	Secret string `json:"secret"`
}

func (c Credential) Valid() bool {
	if c.Mode == "none" {
		return c.Secret == "" && c.Header == ""
	}
	if len(c.Secret) < 1 || len(c.Secret) > 4096 {
		return false
	}
	for _, r := range c.Secret {
		if r < 33 || r > 126 {
			return false
		}
	}
	if c.Mode == "bearer" {
		return c.Header == ""
	}
	// Never permit Cookie, Host, proxy, routing, or protocol headers.
	return c.Mode == "api_key" && (strings.EqualFold(c.Header, "x-api-key") || strings.EqualFold(c.Header, "api-key"))
}
func ParseURL(raw string) (*url.URL, error) {
	u, e := url.Parse(raw)
	if e != nil || len(raw) > 2048 || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || u.Host == "" || u.Opaque != "" || u.Port() != "" && u.Port() != "443" {
		return nil, ErrAddress
	}
	host := u.Hostname()
	if host != strings.ToLower(host) || !hostPattern.MatchString(host) || !strings.Contains(host, ".") || strings.Contains(host, "..") || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return nil, ErrAddress
	}
	if _, e = netip.ParseAddr(host); e == nil {
		return nil, ErrAddress
	}
	return u, nil
}

var blocked = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"), netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
}

func publicIP(a netip.Addr) bool {
	a = a.Unmap()
	if !a.IsValid() || !a.IsGlobalUnicast() || a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast() || a.Zone() != "" {
		return false
	}
	if a.Is6() && !netip.MustParsePrefix("2000::/3").Contains(a) {
		return false
	}
	for _, p := range blocked {
		if p.Contains(a) {
			return false
		}
	}
	return true
}

// Each HTTP request resolves and validates the entire answer, pins the dial to
// an accepted address, verifies the peer, and uses normal hostname TLS checks.
// No environment proxy or keep-alive may bypass a later DNS check.
func guardedDial(u *url.URL, resolve func(context.Context, string, string) ([]netip.Addr, error), dial func(context.Context, string, string) (net.Conn, error)) func(context.Context, string, string) (net.Conn, error) {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		if network != "tcp" || address != net.JoinHostPort(u.Hostname(), "443") {
			return nil, ErrAddress
		}
		ips, e := resolve(ctx, "ip", u.Hostname())
		if e != nil || len(ips) == 0 {
			return nil, ErrNetwork
		}
		for _, ip := range ips {
			if !publicIP(ip) {
				return nil, ErrAddress
			}
		}
		ip := ips[0].Unmap()
		conn, e := dial(ctx, "tcp", net.JoinHostPort(ip.String(), "443"))
		if e != nil {
			return nil, ErrNetwork
		}
		peer, ok := conn.RemoteAddr().(*net.TCPAddr)
		if !ok || peer.AddrPort().Addr().Unmap() != ip {
			conn.Close()
			return nil, ErrAddress
		}
		return conn, nil
	}
}
func publicClient(u *url.URL) *http.Client {
	dial := &net.Dialer{Timeout: 3 * time.Second}
	tr := &http.Transport{Proxy: nil, DisableKeepAlives: true, TLSHandshakeTimeout: 3 * time.Second, ResponseHeaderTimeout: 4 * time.Second, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12}, DialContext: guardedDial(u, net.DefaultResolver.LookupNetIP, dial.DialContext)}
	return &http.Client{Transport: tr, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return ErrAddress }}
}

type Tool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
	Annotations struct {
		ReadOnly bool `json:"readOnlyHint"`
	} `json:"annotations"`
}
type Session struct {
	target            string
	credential        Credential
	client            *http.Client
	session, protocol string
	sequence          int
}

func Connect(ctx context.Context, target string, c Credential) (*Session, []Tool, string, error) {
	u, e := ParseURL(target)
	if e != nil {
		return nil, nil, "", e
	}
	if !c.Valid() {
		return nil, nil, "", ErrArguments
	}
	return connect(ctx, target, c, publicClient(u))
}
func connect(ctx context.Context, target string, c Credential, client *http.Client) (*Session, []Tool, string, error) {
	s := &Session{target: target, credential: c, client: client, protocol: Protocol}
	var init struct {
		Protocol     string `json:"protocolVersion"`
		Capabilities struct {
			Tools json.RawMessage `json:"tools"`
		} `json:"capabilities"`
	}
	if e := s.rpc(ctx, "initialize", map[string]any{"protocolVersion": Protocol, "capabilities": struct{}{}, "clientInfo": map[string]string{"name": "CampusClawPlus", "version": "1"}}, &init); e != nil {
		return nil, nil, "", e
	}
	if init.Protocol != "2025-11-25" && init.Protocol != "2025-06-18" && init.Protocol != "2025-03-26" || len(init.Capabilities.Tools) == 0 || bytes.Equal(init.Capabilities.Tools, []byte("null")) {
		return nil, nil, "", ErrProtocol
	}
	s.protocol = init.Protocol
	if e := s.rpc(ctx, "notifications/initialized", nil, nil); e != nil {
		return nil, nil, "", e
	}
	tools := []Tool{}
	cursor := ""
	seen := map[string]bool{}
	cursors := map[string]bool{}
	for page := 0; page < 4; page++ {
		var list struct {
			Tools []Tool `json:"tools"`
			Next  string `json:"nextCursor"`
		}
		params := map[string]any{}
		if cursor != "" {
			params["cursor"] = cursor
		}
		if e := s.rpc(ctx, "tools/list", params, &list); e != nil {
			return nil, nil, "", e
		}
		if list.Tools == nil || len(tools)+len(list.Tools) > 64 {
			return nil, nil, "", ErrProtocol
		}
		for _, t := range list.Tools {
			if !namePattern.MatchString(t.Name) || seen[t.Name] || len(t.Description) > 1500 {
				return nil, nil, "", ErrProtocol
			}
			seen[t.Name] = true
			tools = append(tools, t)
		}
		if list.Next == "" {
			usable := []Tool{}
			for _, t := range tools {
				if t.Annotations.ReadOnly && validSchema(t.InputSchema) {
					usable = append(usable, t)
				}
			}
			sort.Slice(usable, func(i, j int) bool { return usable[i].Name < usable[j].Name })
			body, _ := json.Marshal(usable)
			sum := sha256.Sum256(body)
			return s, usable, hex.EncodeToString(sum[:]), nil
		}
		if len(list.Next) > 256 || cursors[list.Next] {
			return nil, nil, "", ErrProtocol
		}
		cursors[list.Next] = true
		cursor = list.Next
	}
	return nil, nil, "", ErrProtocol
}
func (s *Session) rpc(ctx context.Context, method string, params, result any) error {
	s.sequence++
	id := s.sequence
	msg := map[string]any{"jsonrpc": "2.0", "method": method}
	if result != nil {
		msg["id"] = id
	}
	if params != nil {
		msg["params"] = params
	}
	body, e := json.Marshal(msg)
	if e != nil || len(body) > 16384 {
		return ErrArguments
	}
	req, e := http.NewRequestWithContext(ctx, "POST", s.target, bytes.NewReader(body))
	if e != nil {
		return ErrAddress
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if method != "initialize" {
		req.Header.Set("MCP-Protocol-Version", s.protocol)
	}
	if s.session != "" {
		req.Header.Set("Mcp-Session-Id", s.session)
	}
	if s.credential.Mode == "bearer" {
		req.Header.Set("Authorization", "Bearer "+s.credential.Secret)
	}
	if s.credential.Mode == "api_key" {
		req.Header.Set(s.credential.Header, s.credential.Secret)
	}
	res, e := s.client.Do(req)
	if e != nil {
		return ErrNetwork
	}
	defer res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 {
		return ErrAuth
	}
	if result == nil {
		if res.StatusCode == 202 {
			return nil
		}
		return ErrProtocol
	}
	if res.StatusCode != 200 {
		return ErrNetwork
	}
	if method == "initialize" {
		s.session = res.Header.Get("Mcp-Session-Id")
		if len(s.session) > 256 {
			return ErrProtocol
		}
		for _, r := range s.session {
			if r < 33 || r > 126 {
				return ErrProtocol
			}
		}
	}
	media, _, e := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if e != nil {
		return ErrProtocol
	}
	reader := io.LimitReader(res.Body, maxBody+1)
	if media == "application/json" {
		raw, e := io.ReadAll(reader)
		if e != nil || len(raw) > maxBody {
			return ErrProtocol
		}
		if s.credential.Secret != "" && bytes.Contains(raw, []byte(s.credential.Secret)) {
			return ErrProtocol
		}
		return decodeReply(raw, id, result)
	}
	if media != "text/event-stream" {
		return ErrProtocol
	}
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 4096), maxBody+1)
	total := 0
	var data []string
	for scanner.Scan() {
		line := scanner.Text()
		total += len(line) + 1
		if total > maxBody {
			return ErrProtocol
		}
		if line == "" {
			if len(data) > 0 {
				raw := []byte(strings.Join(data, "\n"))
				data = nil
				if len(bytes.TrimSpace(raw)) == 0 {
					continue // Empty SSE primer is not a JSON-RPC response.
				}
				var env map[string]json.RawMessage
				if strictjson.Decode(raw, &env) != nil {
					return ErrProtocol
				}
				if _, ok := env["id"]; ok {
					if s.credential.Secret != "" && bytes.Contains(raw, []byte(s.credential.Secret)) {
						return ErrProtocol
					}
					return decodeReply(raw, id, result)
				}
				data = nil
			}
			continue
		}
		if strings.HasPrefix(line, "data:") {
			data = append(data, strings.TrimPrefix(strings.TrimPrefix(line, "data:"), " "))
		}
	}
	return ErrProtocol
}
func decodeReply(raw []byte, id int, result any) error {
	var object map[string]json.RawMessage
	if strictjson.Decode(raw, &object) != nil {
		return ErrProtocol
	}
	var env struct {
		Version string          `json:"jsonrpc"`
		ID      int             `json:"id"`
		Result  json.RawMessage `json:"result"`
		Error   json.RawMessage `json:"error"`
	}
	if json.Unmarshal(raw, &env) != nil || env.Version != "2.0" || env.ID != id || len(env.Error) > 0 || len(env.Result) == 0 || json.Unmarshal(env.Result, result) != nil {
		return ErrProtocol
	}
	return nil
}
func (s *Session) Call(ctx context.Context, t Tool, args map[string]any) (string, error) {
	if !t.Annotations.ReadOnly || !validArguments(t.InputSchema, args) {
		return "", ErrArguments
	}
	var result struct {
		Error   bool `json:"isError"`
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if e := s.rpc(ctx, "tools/call", map[string]any{"name": t.Name, "arguments": args}, &result); e != nil {
		return "", e
	}
	if result.Error {
		return "", ErrNetwork
	}
	var parts []string
	for _, c := range result.Content {
		if c.Type == "text" {
			parts = append(parts, c.Text)
		}
	}
	text := strings.Join(parts, "\n")
	if text == "" || len(text) > 32768 {
		return "", ErrProtocol
	}
	if s.credential.Secret != "" {
		text = strings.ReplaceAll(text, s.credential.Secret, "[凭据已隐藏]")
	}
	return text, nil
}
