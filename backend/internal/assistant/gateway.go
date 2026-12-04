package assistant

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime"
	"net"
	"net/http"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
 "github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type Gateway struct {
 Personal *Store
 Vault *externalmcp.Vault
	config config.Semantic
	http   *http.Client
}

// A current, authenticated digest binds approval to the actual gateway code and
// provider profile. It contains no token, host, ledger identity or credential.
func (g *Gateway) GenerationBinding(parent context.Context) (string, error) {
	ctx, cancel := context.WithTimeout(parent, 3*time.Second)
	defer cancel()
	req, e := http.NewRequestWithContext(ctx, "GET", g.config.URL+"/internal/generation-binding", nil)
	if e != nil {
		return "", e
	}
	req.Header.Set("Authorization", "Bearer "+g.config.Token)
	res, e := g.http.Do(req)
	if e != nil {
		return "", identity.ErrUnavailable
	}
	defer res.Body.Close()
	raw, e := io.ReadAll(io.LimitReader(res.Body, 1025))
	var v struct {
		Digest string `json:"digest"`
	}
	if e != nil || res.StatusCode != 200 || len(raw) > 1024 || strictjson.Decode(raw, &v) != nil || len(v.Digest) != 64 {
		return "", identity.ErrUnavailable
	}
	for _, r := range v.Digest {
		if !(r >= 'a' && r <= 'f' || r >= '0' && r <= '9') {
			return "", identity.ErrUnavailable
		}
	}
	return v.Digest, nil
}

func NewGateway(cfg config.Semantic) *Gateway {
	return &Gateway{config: cfg, http: &http.Client{
		Transport: &http.Transport{
			DialContext:           (&net.Dialer{Timeout: time.Second}).DialContext,
			ResponseHeaderTimeout: 4 * time.Second,
			DisableKeepAlives:     true,
		},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (g *Gateway) Open(ctx context.Context, input Input) (Stream, error) {
 if stream,handled,err:=g.personalOpen(ctx,input);handled{return stream,err}
	raw, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	path := "/internal/generations"
	if len(input.Pages) > 0 {
		path = "/internal/vision-generations"
	}
	req, err := http.NewRequestWithContext(ctx, "POST", g.config.URL+path, bytes.NewReader(raw))
	if err != nil {
		return nil, identity.ErrUnavailable
	}
	req.GetBody = nil
	req.Header.Set("Authorization", "Bearer "+g.config.Token)
	req.Header.Set("Content-Type", "application/json")
	reply, err := g.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if timeout, ok := err.(net.Error); ok && timeout.Timeout() {
			return nil, context.DeadlineExceeded
		}
		return nil, identity.ErrUnavailable
	}
	media, _, err := mime.ParseMediaType(reply.Header.Get("Content-Type"))
	if err != nil || reply.StatusCode != 200 || media != "application/x-ndjson" {
		reply.Body.Close()
		if reply.StatusCode == 429 {
			return nil, ErrBudget
		}
		if reply.StatusCode == 504 {
			return nil, context.DeadlineExceeded
		}
		return nil, identity.ErrUnavailable
	}
	reader := bufio.NewScanner(io.LimitReader(reply.Body, 4<<20))
	reader.Buffer(make([]byte, 4096), 64<<10)
	return &gatewayStream{reader: reader, body: reply.Body}, nil
}

type gatewayStream struct {
	reader *bufio.Scanner
	body   io.ReadCloser
}

func (s *gatewayStream) Next(ctx context.Context) (Event, error) {
	if err := ctx.Err(); err != nil {
		return Event{}, err
	}
	if !s.reader.Scan() {
		if err := ctx.Err(); err != nil {
			return Event{}, err
		}
		return Event{}, ErrInterrupted
	}
	var raw json.RawMessage
	var row map[string]json.RawMessage
	var kind string
	if strictjson.Decode(s.reader.Bytes(), &raw) != nil ||
		json.Unmarshal(raw, &row) != nil || json.Unmarshal(row["kind"], &kind) != nil {
		return Event{}, identity.ErrUnavailable
	}
	switch kind {
	case "token":
		var value string
		if len(row) == 2 && strictjson.Decode(row["text"], &value) == nil {
			return Event{Kind: "token", Text: value}, nil
		}
	case "done":
		if usage := row["usage"]; len(row) == 2 && usage != nil {
			if bytes.Equal(usage, []byte("null")) {
				return Event{Kind: "done"}, nil
			}
			var u struct {
				Input  *int `json:"input_tokens"`
				Output *int `json:"output_tokens"`
			}
			if strictjson.Decode(usage, &u) == nil && u.Input != nil && u.Output != nil && *u.Input >= 0 && *u.Output >= 0 {
				return Event{Kind: "done", Usage: &Usage{Input: *u.Input, Output: *u.Output}}, nil
			}
		}
	case "timeout":
		if len(row) == 1 {
			return Event{}, context.DeadlineExceeded
		}
	case "interrupted":
		if len(row) == 1 {
			return Event{}, ErrInterrupted
		}
	}
	return Event{}, identity.ErrUnavailable
}

func (s *gatewayStream) Close() error { return s.body.Close() }
