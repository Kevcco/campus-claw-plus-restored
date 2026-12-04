// Package semanticclient implements the fixed, authenticated model gateway RPC.
// It never reads model credentials, the budget volume, environment or SQL.
package semanticclient

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"mime"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

const Origin = "http://model-gateway:8093"
const maxBody = 1048576

var ErrConfig = errors.New("invalid private semantic configuration")
var hex32 = regexp.MustCompile(`^[0-9a-f]{32}$`)
var hex64 = regexp.MustCompile(`^[0-9a-f]{64}$`)
var decimal = regexp.MustCompile(`^(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$`)

type Client struct {
	token string
	http  *http.Client
}

func New(origin, token string) (*Client, error) {
	if origin != Origin || !hex64.MatchString(token) {
		return nil, ErrConfig
	}
	transport := &http.Transport{Proxy: nil, DialContext: (&net.Dialer{Timeout: 500 * time.Millisecond}).DialContext,
		MaxResponseHeaderBytes: 8192, ResponseHeaderTimeout: 21 * time.Second, MaxConnsPerHost: 4, IdleConnTimeout: 30 * time.Second, DisableCompression: true}
	return &Client{token: token, http: &http.Client{Transport: transport, Timeout: 21 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}
func (c *Client) Close() { c.http.CloseIdleConnections() }

func validRequest(r semantic.EmbeddingRequest) bool {
	if !hex32.MatchString(r.AttemptID) || r.ProfileID != semantic.ProfileID || (r.Purpose != "query" && r.Purpose != "document") || len(r.Inputs) < 1 || len(r.Inputs) > 16 {
		return false
	}
	total := 0
	maximum := 12288
	if r.Purpose == "document" {
		maximum = 17185
	}
	for _, v := range r.Inputs {
		if !utf8.ValidString(v) || len(v) > maximum || strings.TrimSpace(v) == "" {
			return false
		}
		total += len(v)
		for _, ch := range v {
			if unicode.IsControl(ch) && ch != '\n' && ch != '\t' {
				return false
			}
		}
	}
	if total > 131072 {
		return false
	}
	if r.Purpose == "query" {
		if len(r.Inputs) != 1 || !strings.HasPrefix(r.Inputs[0], semantic.QueryInstruction) {
			return false
		}
		q := strings.TrimPrefix(r.Inputs[0], semantic.QueryInstruction)
		if strings.TrimSpace(q) != q || utf8.RuneCountInString(q) < 1 || utf8.RuneCountInString(q) > 2000 {
			return false
		}
		for _, ch := range q {
			if unicode.IsControl(ch) {
				return false
			}
		}
	}
	return true
}

// Failure contains only whitelisted gateway state, never an upstream body.
type Failure struct {
	Reason, AttemptState string
	timeout              bool
}

func (f *Failure) Error() string { return "semantic model unavailable" }
func (f *Failure) BuildFailureReason() string {
	switch f.Reason {
	case "budget_exhausted", "billing_limit_breached":
		return "budget_exhausted"
	case "billing_unconfirmed":
		return "billing_unconfirmed"
	case "model_timeout":
		return "model_timeout"
	}
	return "model_unavailable"
}
func (f *Failure) Unwrap() error {
	if f.timeout {
		return context.DeadlineExceeded
	}
	return semantic.ErrEmbeddingUnavailable
}

func (c *Client) call(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	r, err := http.NewRequestWithContext(ctx, method, Origin+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, semantic.ErrEmbeddingUnavailable
	}
	r.Header.Set("Authorization", "Bearer "+c.token)
	if method == http.MethodPost {
		r.Header.Set("Content-Type", "application/json")
	}
	response, err := c.http.Do(r)
	if err != nil {
		if ctx.Err() != nil {
			return 0, nil, ctx.Err()
		}
		return 0, nil, semantic.ErrEmbeddingUnavailable
	}
	defer response.Body.Close()
	media, _, err := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if err != nil || media != "application/json" || len(response.Header.Values("Content-Type")) != 1 || response.Header.Get("Content-Encoding") != "" || len(response.Header.Values("Cache-Control")) != 1 || response.Header.Get("Cache-Control") != "no-store" {
		return 0, nil, semantic.ErrEmbeddingUnavailable
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, maxBody+1))
	if ctx.Err() != nil {
		return 0, nil, ctx.Err()
	}
	if err != nil || len(raw) > maxBody {
		return 0, nil, semantic.ErrEmbeddingUnavailable
	}
	return response.StatusCode, raw, nil
}

func (c *Client) Healthy(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	code, raw, err := c.call(ctx, "GET", "/internal/health", nil)
	if err != nil || code != 200 {
		return false
	}
	var h struct {
		Status  string `json:"status"`
		Profile string `json:"profile_id"`
	}
	return strictjson.Decode(raw, &h) == nil && h.Status == "ready" && h.Profile == semantic.ProfileID && ctx.Err() == nil
}

func (c *Client) Embed(ctx context.Context, input semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	bad := semantic.EmbeddingBatch{}
	if !validRequest(input) {
		return bad, semantic.ErrEmbeddingInput
	}
	budget := 20 * time.Second
	if input.Purpose == "query" {
		budget = semantic.QueryModelTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	body, err := json.Marshal(input)
	if err != nil || len(body) > maxBody {
		return bad, semantic.ErrEmbeddingInput
	}
	code, raw, err := c.call(ctx, "POST", "/internal/embeddings", body)
	if err != nil {
		return bad, err
	}
	if code != 200 {
		return bad, decodeFailure(code, raw, input.AttemptID)
	}
	result, err := decodeBatch(raw, input)
	if ctx.Err() != nil {
		return bad, ctx.Err()
	}
	return result, err
}

func decodeBatch(raw []byte, input semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	bad := semantic.EmbeddingBatch{}
	var r struct {
		Attempt    string `json:"attempt_id"`
		Profile    string `json:"profile_id"`
		Dimensions int    `json:"dimensions"`
		Vectors    []struct {
			Index  *int   `json:"index"`
			SHA    string `json:"sha256"`
			Base64 string `json:"f32le_base64"`
		} `json:"vectors"`
		Usage *struct {
			Prompt int64  `json:"prompt_tokens"`
			Total  int64  `json:"total_tokens"`
			USD    string `json:"provider_cost_usd"`
			Units  *int64 `json:"budget_units"`
		} `json:"usage"`
	}
	if strictjson.Decode(raw, &r) != nil || r.Attempt != input.AttemptID || r.Profile != semantic.ProfileID || r.Dimensions != semantic.Dimensions || len(r.Vectors) != len(input.Inputs) || r.Usage == nil {
		return bad, semantic.ErrEmbeddingUnavailable
	}
	u := r.Usage
	if u.Prompt < 1 || u.Prompt > int64(len(input.Inputs))*40960 || u.Total != u.Prompt || u.Units == nil || !validFee(u.USD, u.Prompt, *u.Units) {
		return bad, semantic.ErrEmbeddingUnavailable
	}
	result := semantic.EmbeddingBatch{AttemptID: r.Attempt, Artifacts: make([]semantic.EmbeddingArtifact, len(r.Vectors)), Usage: semantic.EmbeddingUsage{PromptTokens: u.Prompt, ProviderCostUSD: u.USD, BudgetUnits: *u.Units}}
	seen := make([]bool, len(r.Vectors))
	for _, v := range r.Vectors {
		if v.Index == nil || *v.Index < 0 || *v.Index >= len(seen) || seen[*v.Index] || !hex64.MatchString(v.SHA) || len(v.Base64) != 21848 {
			return bad, semantic.ErrEmbeddingUnavailable
		}
		seen[*v.Index] = true
		b, err := base64.StdEncoding.Strict().DecodeString(v.Base64)
		if err != nil || base64.StdEncoding.EncodeToString(b) != v.Base64 {
			return bad, semantic.ErrEmbeddingUnavailable
		}
		digest, _ := hex.DecodeString(v.SHA)
		var sum [32]byte
		copy(sum[:], digest)
		vector, err := semantic.DecodeVector(b, sum)
		if err != nil {
			return bad, semantic.ErrEmbeddingUnavailable
		}
		result.Artifacts[*v.Index] = semantic.EmbeddingArtifact{Bytes: b, Digest: sum, Vector: vector}
	}
	return result, nil
}

func validFee(text string, tokens, units int64) bool {
	if len(text) > 64 || units < 0 || units > 9007199254740991 {
		return false
	}
	m := decimal.FindStringSubmatch(text)
	if m == nil {
		return false
	}
	exponent := 0
	var err error
	if m[3] != "" {
		exponent, err = strconv.Atoi(m[3])
		if err != nil {
			return false
		}
	}
	digits := strings.TrimLeft(m[1]+m[2], "0")
	if len(digits) > 32 {
		return false
	}
	if digits == "" {
		digits = "0"
	}
	// Bound exponent before subtraction, including values that overflow int.
	if exponent < -1024 || exponent > 128 {
		return false
	}
	scale := len(m[2]) - exponent
	if scale < -64 || scale > 1024 {
		return false
	}
	n, _ := new(big.Int).SetString(digits, 10)
	d := big.NewInt(1)
	if scale >= 0 {
		d.Exp(big.NewInt(10), big.NewInt(int64(scale)), nil)
	} else {
		n.Mul(n, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(-scale)), nil))
	}
	if new(big.Int).Mul(new(big.Int).Set(n), big.NewInt(100000000)).Cmp(new(big.Int).Mul(big.NewInt(tokens), d)) > 0 {
		return false
	}
	rounded := new(big.Int).Mul(n, big.NewInt(10000000))
	rounded.Add(rounded, new(big.Int).Sub(new(big.Int).Set(d), big.NewInt(1)))
	rounded.Quo(rounded, d)
	return rounded.IsInt64() && rounded.Int64() == units
}

func decodeFailure(code int, raw []byte, attempt string) error {
	var m map[string]json.RawMessage
	if strictjson.Decode(raw, &m) != nil || len(m) != 3 {
		return semantic.ErrEmbeddingUnavailable
	}
	for _, k := range []string{"attempt_id", "reason", "attempt_state"} {
		if _, ok := m[k]; !ok {
			return semantic.ErrEmbeddingUnavailable
		}
	}
	var reason, state string
	if json.Unmarshal(m["reason"], &reason) != nil || json.Unmarshal(m["attempt_state"], &state) != nil {
		return semantic.ErrEmbeddingUnavailable
	}
	if !bytes.Equal(bytes.TrimSpace(m["attempt_id"]), []byte("null")) {
		var id string
		if json.Unmarshal(m["attempt_id"], &id) != nil || id != attempt {
			return semantic.ErrEmbeddingUnavailable
		}
	}
	allowed := map[int]string{400: "invalid_request", 401: "unauthenticated", 409: "attempt_exists", 429: "busy", 503: "model_unavailable,budget_unavailable,budget_exhausted,billing_unconfirmed,billing_limit_breached", 504: "model_timeout"}
	contains := func(list, value string) bool {
		for _, v := range strings.Split(list, ",") {
			if value != "" && v == value {
				return true
			}
		}
		return false
	}
	if !contains(allowed[code], reason) || !contains("absent,prepared,sent,unknown,settled,canceled,overrun", state) {
		return semantic.ErrEmbeddingUnavailable
	}
	return &Failure{Reason: reason, AttemptState: state, timeout: code == 504}
}
