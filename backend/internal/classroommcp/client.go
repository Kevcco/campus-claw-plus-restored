package classroommcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"reflect"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

var (
	ErrUnavailable = errors.New("classroom tool unavailable")
	ErrQuestion    = errors.New("invalid classroom tool question")
)

type Client struct {
	token string
	http  *http.Client
}

type lookupIP func(context.Context, string, string) ([]netip.Addr, error)
type dialNetwork func(context.Context, string, string) (net.Conn, error)

func NewClient(token, address string) (*Client, error) {
	ip, err := netip.ParseAddr(address)
	if !ValidToken(token) || err != nil || !ip.Is4() || !ip.IsPrivate() {
		return nil, ErrUnavailable
	}
	dial := (&net.Dialer{Timeout: time.Second}).DialContext
	return pinnedClient(token, ip, net.DefaultResolver.LookupNetIP, dial), nil
}

func pinnedClient(token string, pinned netip.Addr, lookup lookupIP, dial dialNetwork) *Client {
	tr := &http.Transport{DisableKeepAlives: true,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			if network != "tcp" || address != "mcp:8090" {
				return nil, ErrUnavailable
			}
			answers, err := lookup(ctx, "ip4", "mcp")
			if err != nil {
				return nil, err
			}
			if len(answers) != 1 || answers[0] != pinned {
				return nil, ErrUnavailable
			}
			return dial(ctx, "tcp", net.JoinHostPort(pinned.String(), "8090"))
		}}
	return &Client{token: token, http: &http.Client{Transport: tr,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *Client) CheckStep(parent context.Context, question string) (ToolResult, error) {
	if !validText(question) {
		return ToolResult{}, ErrQuestion
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	initialization, err := c.exchange(ctx, "1", "initialize", map[string]any{
		"protocolVersion": ProtocolVersion, "capabilities": struct{}{},
		"clientInfo": map[string]string{"name": "campus-assistant", "version": "1.0.0"},
	})
	if err != nil {
		return ToolResult{}, err
	}
	var init struct {
		Protocol     string `json:"protocolVersion"`
		Capabilities struct {
			Tools struct {
				ListChanged bool `json:"listChanged"`
			} `json:"tools"`
		} `json:"capabilities"`
		Info struct {
			Name    string `json:"name"`
			Version string `json:"version"`
		} `json:"serverInfo"`
	}
	if strictjson.Decode(initialization, &init) != nil || init.Protocol != ProtocolVersion ||
		init.Info.Name != "campus-classroom-tools" || init.Info.Version != "1.0.0" {
		return ToolResult{}, ErrUnavailable
	}
	if _, err = c.exchange(ctx, "", "notifications/initialized", nil); err != nil {
		return ToolResult{}, err
	}
	list, err := c.exchange(ctx, "2", "tools/list", nil)
	if err != nil {
		return ToolResult{}, err
	}
	var found struct {
		Tools []ToolDescriptor `json:"tools"`
	}
	if strictjson.Decode(list, &found) != nil || len(found.Tools) != 1 ||
		found.Tools[0].Name != ArithmeticTool || !sameSchema(found.Tools[0].InputSchema, arithmeticSchema) {
		return ToolResult{}, ErrUnavailable
	}
	raw, err := c.exchange(ctx, "3", "tools/call", map[string]any{
		"name": ArithmeticTool, "arguments": map[string]string{"question": question},
	})
	if err != nil {
		return ToolResult{}, err
	}
	var result struct {
		Content []Content `json:"content"`
		IsError *bool     `json:"isError"`
	}
	if strictjson.Decode(raw, &result) != nil || result.IsError == nil ||
		len(result.Content) != 1 || result.Content[0].Type != "text" || !validText(result.Content[0].Text) {
		return ToolResult{}, ErrUnavailable
	}
	return ToolResult{Content: result.Content, IsError: *result.IsError}, nil
}

func sameSchema(got, want json.RawMessage) bool {
	var x, y any
	return json.Unmarshal(got, &x) == nil && json.Unmarshal(want, &y) == nil && reflect.DeepEqual(x, y)
}

func (c *Client) exchange(ctx context.Context, id, method string, params any) (json.RawMessage, error) {
	msg := request{JSONRPC: "2.0", ID: json.RawMessage(id), Method: method}
	if params != nil {
		var err error
		msg.Params, err = json.Marshal(params)
		if err != nil {
			return nil, ErrUnavailable
		}
	}
	payload, err := json.Marshal(msg)
	if err != nil {
		return nil, ErrUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, Endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, ErrUnavailable
	}
	req.GetBody = nil
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("MCP-Protocol-Version", ProtocolVersion)
	reply, err := c.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrUnavailable
	}
	defer reply.Body.Close()
	if id == "" && reply.StatusCode == http.StatusAccepted {
		return nil, nil
	}
	if reply.StatusCode != http.StatusOK {
		return nil, ErrUnavailable
	}
	media, _, err := mime.ParseMediaType(reply.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return nil, ErrUnavailable
	}
	raw, err := io.ReadAll(io.LimitReader(reply.Body, 65537))
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	var out response
	if err != nil || len(raw) > 65536 || strictjson.Decode(raw, &out) != nil ||
		out.JSONRPC != "2.0" || string(out.ID) != id || out.Error != nil || len(out.Result) == 0 {
		return nil, ErrUnavailable
	}
	return out.Result, nil
}
