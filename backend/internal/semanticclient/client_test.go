package semanticclient

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func input() semantic.EmbeddingRequest {
	return semantic.EmbeddingRequest{AttemptID: strings.Repeat("1", 32), ProfileID: semantic.ProfileID, Purpose: "query", Inputs: []string{semantic.QueryInstruction + "课😀"}}
}
func fixture(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	s := httptest.NewServer(handler)
	c, e := New(Origin, strings.Repeat("a", 64))
	if e != nil {
		t.Fatal(e)
	}
	c.http.Transport.(*http.Transport).DialContext = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, s.Listener.Addr().String())
	}
	t.Cleanup(func() { c.Close(); s.Close() })
	return c
}
func response() map[string]any {
	raw := make([]byte, 16384)
	binary.LittleEndian.PutUint32(raw, 0x3f800000)
	sum := sha256.Sum256(raw)
	return map[string]any{"attempt_id": input().AttemptID, "profile_id": semantic.ProfileID, "dimensions": 4096,
		"vectors": []any{map[string]any{"index": 0, "sha256": hex.EncodeToString(sum[:]), "f32le_base64": base64.StdEncoding.EncodeToString(raw)}},
		"usage":   map[string]any{"prompt_tokens": 1, "total_tokens": 1, "provider_cost_usd": "1e-8", "budget_units": 1}}
}
func headers(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
}

func TestFixedConfiguration(t *testing.T) {
	for _, url := range []string{"", Origin + "/", Origin + "?q=x", "http://127.0.0.1:8093", "https://model-gateway:8093"} {
		if _, e := New(url, strings.Repeat("a", 64)); e != ErrConfig {
			t.Fatal("origin accepted")
		}
	}
	for _, token := range []string{"", strings.Repeat("A", 64), strings.Repeat("a", 63), strings.Repeat("a", 64) + " "} {
		if _, e := New(Origin, token); e != ErrConfig {
			t.Fatal("token accepted")
		}
	}
	c, _ := New(Origin, strings.Repeat("a", 64))
	defer c.Close()
	transport := c.http.Transport.(*http.Transport)
	if transport.Proxy != nil || transport.MaxResponseHeaderBytes != 8192 || !transport.DisableCompression || c.http.Timeout != 21*time.Second || transport.ResponseHeaderTimeout != 21*time.Second {
		t.Fatal("transport boundary")
	}
}

func TestRealHTTPExactVectorAndUsage(t *testing.T) {
	var calls atomic.Int32
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		headers(w)
		if r.Host != "model-gateway:8093" || r.Header.Get("Authorization") != "Bearer "+strings.Repeat("a", 64) {
			t.Error("fixed target and auth")
		}
		if r.URL.Path == "/internal/health" {
			fmt.Fprintf(w, `{"status":"ready","profile_id":%q}`, semantic.ProfileID)
			return
		}
		var got semantic.EmbeddingRequest
		if json.NewDecoder(r.Body).Decode(&got) != nil || got.Inputs[0] != input().Inputs[0] || r.ContentLength < 1 {
			t.Error("request bytes or framing")
		}
		json.NewEncoder(w).Encode(response())
	})
	if !c.Healthy(context.Background()) {
		t.Fatal("health")
	}
	r, e := c.Embed(context.Background(), input())
	if e != nil || len(r.Artifacts) != 1 || r.Artifacts[0].Vector[0] != 1 || r.Usage.BudgetUnits != 1 || calls.Load() != 2 {
		t.Fatal("actual result", e)
	}
}

func TestInvalidInputNeverDispatches(t *testing.T) {
	var calls atomic.Int32
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) { calls.Add(1) })
	changes := []func(*semantic.EmbeddingRequest){func(r *semantic.EmbeddingRequest) { r.AttemptID = "bad" }, func(r *semantic.EmbeddingRequest) { r.ProfileID = "bad" }, func(r *semantic.EmbeddingRequest) { r.Purpose = "calibration_batch" }, func(r *semantic.EmbeddingRequest) { r.Inputs = []string{"plain"} }, func(r *semantic.EmbeddingRequest) { r.Inputs = []string{semantic.QueryInstruction + " x"} }, func(r *semantic.EmbeddingRequest) { r.Inputs = []string{semantic.QueryInstruction + "\u0085x"} }, func(r *semantic.EmbeddingRequest) { r.Purpose = "document"; r.Inputs = []string{string([]byte{255})} }, func(r *semantic.EmbeddingRequest) {
		r.Purpose = "document"
		r.Inputs = []string{strings.Repeat("x", 17186)}
	}}
	for _, change := range changes {
		r := input()
		change(&r)
		if _, e := c.Embed(context.Background(), r); !errors.Is(e, semantic.ErrEmbeddingInput) {
			t.Fatal("invalid input", e)
		}
	}
	r := input()
	r.Inputs = []string{semantic.QueryInstruction + "\ufeffx"}
	if !validRequest(r) {
		t.Fatal("FEFF boundary")
	}
	if calls.Load() != 0 {
		t.Fatal("invalid request dispatched")
	}
}

func TestDocumentInputBoundaryPreservesWholeReviewedQuote(t *testing.T) {
	longest := strings.Repeat("😀", 200) + "\n" + strings.Repeat("😀", 4096)
	if len(longest) != 17185 {
		t.Fatal("fixture UTF8 length")
	}
	received := make(chan string, 1)
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		var request semantic.EmbeddingRequest
		if json.NewDecoder(r.Body).Decode(&request) != nil || len(request.Inputs) != 1 {
			w.WriteHeader(400)
			return
		}
		received <- request.Inputs[0]
		headers(w)
		json.NewEncoder(w).Encode(response())
	})
	r := input()
	r.Purpose = "document"
	r.Inputs = []string{longest}
	if _, err := c.Embed(context.Background(), r); err != nil {
		t.Fatal("valid reviewed input refused", err)
	}
	if <-received != longest {
		t.Fatal("reviewed input truncated")
	}
	r.Inputs = []string{longest + "x"}
	if _, err := c.Embed(context.Background(), r); !errors.Is(err, semantic.ErrEmbeddingInput) {
		t.Fatal("document byte limit", err)
	}
	r.Inputs = make([]string, 8)
	for i := range r.Inputs {
		r.Inputs[i] = strings.Repeat("x", 16384)
	}
	if !validRequest(r) {
		t.Fatal("exact total byte boundary")
	}
	r.Inputs = append(r.Inputs, "x")
	if validRequest(r) {
		t.Fatal("total cap enlarged")
	}
}

func TestReceiptExactArithmeticAndBounds(t *testing.T) {
	for _, v := range []struct {
		cost          string
		tokens, units int64
		valid         bool
	}{{"0", 1, 0, true}, {"1e-8", 1, 1, true}, {"0.0000001", 10, 1, true}, {"1e-1000", 1, 1, true}, {"1e-8", 1, 0, false}, {"0.000000010000000001", 1, 1, false}, {"1e2000", 1, 1, false}, {"1e-2000", 1, 1, false}, {"NaN", 1, 0, false}, {"-1", 1, 0, false}} {
		if validFee(v.cost, v.tokens, v.units) != v.valid {
			t.Fatal("fee boundary", v.cost)
		}
	}
}

func TestMalformedRepliesNeverReturnPartialVectors(t *testing.T) {
	mutations := []func(map[string]any){
		func(m map[string]any) { m["attempt_id"] = strings.Repeat("2", 32) }, func(m map[string]any) { m["extra"] = 1 }, func(m map[string]any) { m["dimensions"] = 4095 },
		func(m map[string]any) { delete(m["usage"].(map[string]any), "budget_units") }, func(m map[string]any) { m["usage"].(map[string]any)["budget_units"] = 0 }, func(m map[string]any) { m["usage"].(map[string]any)["provider_cost_usd"] = "0.00000002" },
		func(m map[string]any) { delete(m["vectors"].([]any)[0].(map[string]any), "index") }, func(m map[string]any) { m["vectors"].([]any)[0].(map[string]any)["index"] = 1 }, func(m map[string]any) { m["vectors"].([]any)[0].(map[string]any)["sha256"] = strings.Repeat("0", 64) },
		func(m map[string]any) {
			v := m["vectors"].([]any)[0].(map[string]any)
			raw := make([]byte, 16384)
			sum := sha256.Sum256(raw)
			v["sha256"] = hex.EncodeToString(sum[:])
			v["f32le_base64"] = base64.StdEncoding.EncodeToString(raw)
		},
	}
	for i, mutate := range mutations {
		m := response()
		mutate(m)
		raw, _ := json.Marshal(m)
		if batch, e := decodeBatch(raw, input()); e == nil || len(batch.Artifacts) != 0 {
			t.Fatal("malformed accepted", i)
		}
	}
	raw, _ := json.Marshal(response())
	for _, bad := range [][]byte{append(raw, []byte(`{}`)...), []byte(strings.Replace(string(raw), `"dimensions":4096`, `"dimensions":4096,"dimensions":4096`, 1)), []byte(strings.Replace(string(raw), `"index":0`, `"Index":0`, 1))} {
		if _, e := decodeBatch(bad, input()); e == nil {
			t.Fatal("ambiguous reply accepted")
		}
	}
}

func TestPrivateFailuresAndNoRedirectRetry(t *testing.T) {
	for reason, want := range map[string]string{"budget_exhausted": "budget_exhausted", "billing_limit_breached": "budget_exhausted", "billing_unconfirmed": "billing_unconfirmed", "model_timeout": "model_timeout", "model_unavailable": "model_unavailable"} {
		if (&Failure{Reason: reason}).BuildFailureReason() != want {
			t.Fatal("durable build failure classification", reason)
		}
	}
	for code, reason := range map[int]string{400: "invalid_request", 401: "unauthenticated", 409: "attempt_exists", 429: "busy", 503: "billing_unconfirmed", 504: "model_timeout"} {
		raw := []byte(fmt.Sprintf(`{"attempt_id":%q,"reason":%q,"attempt_state":"unknown"}`, input().AttemptID, reason))
		e := decodeFailure(code, raw, input().AttemptID)
		var f *Failure
		if !errors.As(e, &f) || f.Reason != reason || errors.Is(e, context.DeadlineExceeded) != (code == 504) {
			t.Fatal("failure mapping", code, e)
		}
	}
	for _, raw := range []string{`{"attempt_id":null,"reason":"budget_unavailable,budget_exhausted","attempt_state":"unknown"}`, `{"attempt_id":null,"reason":"billing_unconfirmed","attempt_state":"sent,unknown"}`, `{"attempt_id":null,"reason":"billing_unconfirmed","attempt_state":"unknown","secret":"x"}`} {
		if _, ok := decodeFailure(503, []byte(raw), input().AttemptID).(*Failure); ok {
			t.Fatal("unregistered failure accepted")
		}
	}
	var calls atomic.Int32
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		headers(w)
		w.Header().Set("Location", "/other")
		w.WriteHeader(307)
		io.WriteString(w, `{}`)
	})
	if _, e := c.Embed(context.Background(), input()); e == nil || calls.Load() != 1 {
		t.Fatal("redirect or retry")
	}
}

func TestAbsoluteDeadlineAndCancellation(t *testing.T) {
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		headers(w)
		w.WriteHeader(200)
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
		case <-time.After(2 * time.Second):
		}
	})
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, e := c.Embed(ctx, input()); !errors.Is(e, context.DeadlineExceeded) || time.Since(start) > 500*time.Millisecond {
		t.Fatal("short deadline ignored", e)
	}
	ctx2, stop := context.WithCancel(context.Background())
	stop()
	if _, e := c.Embed(ctx2, input()); !errors.Is(e, context.Canceled) {
		t.Fatal("cancellation lost", e)
	}
}

func TestTransportRejectsAmbiguousHeadersAndOversizedBody(t *testing.T) {
	for _, kind := range []string{"cache_duplicate", "type_duplicate", "encoding", "large_header", "large_body", "truncated"} {
		t.Run(kind, func(t *testing.T) {
			c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
				headers(w)
				switch kind {
				case "cache_duplicate":
					w.Header().Add("Cache-Control", "public")
				case "type_duplicate":
					w.Header().Add("Content-Type", "application/json")
				case "encoding":
					w.Header().Set("Content-Encoding", "gzip")
				case "large_header":
					w.Header().Set("X-Big", strings.Repeat("x", 8193))
				case "large_body":
					io.WriteString(w, strings.Repeat("x", maxBody+1))
					return
				case "truncated":
					w.Header().Set("Content-Length", "100")
					io.WriteString(w, `{}`)
					return
				}
				json.NewEncoder(w).Encode(response())
			})
			if got, err := c.Embed(context.Background(), input()); err == nil || len(got.Artifacts) != 0 {
				t.Fatal("untrusted transport envelope accepted")
			}
		})
	}
}
