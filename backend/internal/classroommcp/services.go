package classroommcp

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var serviceHost = regexp.MustCompile(`^mcp-addon-[a-z0-9][a-z0-9-]{0,40}$`)
var toolName = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

// ServiceURL accepts only named HTTP services on the isolated classroom network.
func ServiceURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "http" && serviceHost.MatchString(u.Hostname()) && u.Port() == "8090" && raw == "http://"+u.Hostname()+":8090/mcp"
}
func Reference(raw string) (endpoint, name string, ok bool) {
	endpoint, name, ok = strings.Cut(raw, "#")
	return endpoint, name, ok && ServiceURL(endpoint) && toolName.MatchString(name)
}

type RemoteTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
	Annotations struct {
		ReadOnly bool `json:"readOnlyHint"`
	} `json:"annotations"`
}
type RemoteSession struct {
	target  string
	client  *http.Client
	session string
}
type ClassroomNetwork struct {
	prefix  netip.Prefix
	builtin netip.Addr
}

func NewClassroomNetwork(ip string) *ClassroomNetwork {
	addr, err := netip.ParseAddr(ip)
	if err != nil || !addr.Is4() || !addr.IsPrivate() {
		return nil
	}
	local, err := net.InterfaceAddrs()
	if err != nil {
		return nil
	}
	var found netip.Prefix
	for _, a := range local {
		p, err := netip.ParsePrefix(a.String())
		if err == nil && p.Contains(addr) && p.Bits() > found.Bits() {
			found = p.Masked()
		}
	}
	if !found.IsValid() || found.Bits() < 16 {
		return nil
	}
	return &ClassroomNetwork{prefix: found, builtin: addr}
}
func (n *ClassroomNetwork) Connect(ctx context.Context, target string) (*RemoteSession, []RemoteTool, error) {
	if n == nil || !ServiceURL(target) {
		return nil, nil, ErrQuestion
	}
	u, _ := url.Parse(target)
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", u.Hostname())
	if err != nil || len(ips) != 1 {
		return nil, nil, ErrUnavailable
	}
	ip := ips[0].Unmap()
	if !n.prefix.Contains(ip) || ip == n.builtin || ip == n.prefix.Addr() || ip == n.prefix.Addr().Next() {
		return nil, nil, ErrUnavailable
	}
	local, err := net.InterfaceAddrs()
	if err != nil {
		return nil, nil, ErrUnavailable
	}
	for _, a := range local {
		if p, e := netip.ParsePrefix(a.String()); e == nil && p.Addr().Unmap() == ip {
			return nil, nil, ErrUnavailable
		}
	}
	dial := net.Dialer{Timeout: 2 * time.Second}
	transport := &http.Transport{DisableKeepAlives: true, DialContext: func(c context.Context, network, address string) (net.Conn, error) {
		if network != "tcp" || address != u.Host {
			return nil, ErrUnavailable
		}
		return dial.DialContext(c, "tcp4", net.JoinHostPort(ip.String(), "8090"))
	}}
	s := &RemoteSession{target: target, client: &http.Client{Transport: transport, Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return ErrUnavailable }}}
	var init struct {
		Protocol string `json:"protocolVersion"`
	}
	if err = s.rpc(ctx, 1, "initialize", map[string]any{"protocolVersion": ProtocolVersion, "capabilities": struct{}{}, "clientInfo": map[string]string{"name": "CampusClawPlus", "version": "1"}}, &init); err != nil || init.Protocol != ProtocolVersion {
		return nil, nil, ErrUnavailable
	}
	if err = s.rpc(ctx, 0, "notifications/initialized", nil, nil); err != nil {
		return nil, nil, err
	}
	var list struct {
		Tools []RemoteTool `json:"tools"`
	}
	if err = s.rpc(ctx, 2, "tools/list", map[string]any{}, &list); err != nil || len(list.Tools) > 64 {
		return nil, nil, ErrUnavailable
	}
	tools := []RemoteTool{}
	seen := map[string]bool{}
	for _, t := range list.Tools {
		if t.Annotations.ReadOnly && toolName.MatchString(t.Name) && !seen[t.Name] && len(t.Description) <= 1500 && len(t.InputSchema) <= 3000 && supportedSchema(t.InputSchema) {
			tools = append(tools, t)
			seen[t.Name] = true
		}
	}
	return s, tools, nil
}
func (s *RemoteSession) rpc(ctx context.Context, id int, method string, params, result any) error {
	msg := map[string]any{"jsonrpc": "2.0", "method": method}
	if id != 0 {
		msg["id"] = id
	}
	if params != nil {
		msg["params"] = params
	}
	raw, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", s.target, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("MCP-Protocol-Version", ProtocolVersion)
	if s.session != "" {
		req.Header.Set("Mcp-Session-Id", s.session)
	}
	res, err := s.client.Do(req)
	if err != nil {
		return ErrUnavailable
	}
	defer res.Body.Close()
	if method == "initialize" {
		s.session = res.Header.Get("Mcp-Session-Id")
		if len(s.session) > 256 {
			return ErrUnavailable
		}
	}
	if id == 0 && res.StatusCode == 202 {
		return nil
	}
	if res.StatusCode != 200 {
		return ErrUnavailable
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(b) > 65536 {
		return ErrUnavailable
	}
	var envelope struct {
		Version string          `json:"jsonrpc"`
		ID      int             `json:"id"`
		Result  json.RawMessage `json:"result"`
		Error   json.RawMessage `json:"error"`
	}
	if json.Unmarshal(b, &envelope) != nil || envelope.Version != "2.0" || envelope.ID != id || len(envelope.Error) > 0 || json.Unmarshal(envelope.Result, result) != nil {
		return ErrUnavailable
	}
	return nil
}

type argumentSchema struct {
	Type       string
	Properties map[string]struct {
		Type string
		Enum []any
	}
	Required []string
}

func supportedSchema(raw []byte) bool {
	var s argumentSchema
	if json.Unmarshal(raw, &s) != nil || s.Type != "object" || len(s.Properties) > 12 {
		return false
	}
	for name, p := range s.Properties {
		if !toolName.MatchString(name) {
			return false
		}
		switch p.Type {
		case "string", "number", "integer", "boolean":
		default:
			return false
		}
	}
	for _, key := range s.Required {
		if _, ok := s.Properties[key]; !ok {
			return false
		}
	}
	return true
}
func (s *RemoteSession) Call(ctx context.Context, t RemoteTool, args map[string]any) (string, error) {
	var schema argumentSchema
	if json.Unmarshal(t.InputSchema, &schema) != nil || !t.Annotations.ReadOnly || args == nil {
		return "", ErrQuestion
	}
	for _, key := range schema.Required {
		if _, ok := args[key]; !ok {
			return "", ErrQuestion
		}
	}
	for key, value := range args {
		p, ok := schema.Properties[key]
		if !ok {
			return "", ErrQuestion
		}
		switch v := value.(type) {
		case string:
			if p.Type != "string" || len(v) > 2048 {
				return "", ErrQuestion
			}
		case float64:
			if !(p.Type == "number" || p.Type == "integer" && v == float64(int64(v))) {
				return "", ErrQuestion
			}
		case bool:
			if p.Type != "boolean" {
				return "", ErrQuestion
			}
		default:
			return "", ErrQuestion
		}
		if len(p.Enum) > 0 {
			ok = false
			for _, choice := range p.Enum {
				a, _ := json.Marshal(choice)
				b, _ := json.Marshal(value)
				if bytes.Equal(a, b) {
					ok = true
				}
			}
			if !ok {
				return "", ErrQuestion
			}
		}
	}
	var res ToolResult
	if err := s.rpc(ctx, 3, "tools/call", map[string]any{"name": t.Name, "arguments": args}, &res); err != nil || res.IsError {
		return "", ErrUnavailable
	}
	var parts []string
	for _, c := range res.Content {
		if c.Type == "text" {
			parts = append(parts, c.Text)
		}
	}
	text := strings.Join(parts, "\n")
	if text == "" {
		return "", ErrUnavailable
	}
	return text, nil
}
