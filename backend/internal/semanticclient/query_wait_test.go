package semanticclient

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

type deadlineTransport struct {
	base  http.RoundTripper
	check func(context.Context)
}

func (d deadlineTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	d.check(r.Context())
	return d.base.RoundTrip(r)
}

func (d deadlineTransport) CloseIdleConnections() {
	if c, ok := d.base.(interface{ CloseIdleConnections() }); ok {
		c.CloseIdleConnections()
	}
}

func TestApprovedQueryWaitAndShorterCallerDeadline(t *testing.T) {
	for _, tt := range []struct {
		name, purpose        string
		caller, lower, upper time.Duration
	}{
		{"query-ten", "query", 0, 9500 * time.Millisecond, 10 * time.Second},
		{"document-eight-caller", "document", 8 * time.Second, 7500 * time.Millisecond, 8 * time.Second},
		{"document-twenty", "document", 0, 19500 * time.Millisecond, 20 * time.Second},
		{"document-shorter-caller", "document", 100 * time.Millisecond, 0, 100 * time.Millisecond},
		{"shorter-caller", "query", 100 * time.Millisecond, 0, 100 * time.Millisecond},
	} {
		t.Run(tt.name, func(t *testing.T) {
			c := fixture(t, func(w http.ResponseWriter, r *http.Request) { headers(w); json.NewEncoder(w).Encode(response()) })
			observed := 0
			c.http.Transport = deadlineTransport{c.http.Transport, func(ctx context.Context) {
				observed++
				d, ok := ctx.Deadline()
				left := time.Until(d)
				if !ok || left <= tt.lower || left > tt.upper {
					t.Fatal("approved absolute deadline absent or expanded", left)
				}
			}}
			ctx := context.Background()
			if tt.caller > 0 {
				var cancel context.CancelFunc
				ctx, cancel = context.WithTimeout(ctx, tt.caller)
				defer cancel()
			}
			request := input()
			request.Purpose = tt.purpose
			if tt.purpose == "document" {
				request.Inputs = []string{"title\nsource"}
			}
			if _, err := c.Embed(ctx, request); err != nil || observed != 1 {
				t.Fatal("one request with approved deadline", err)
			}
		})
	}
	// The new query deadline must survive the old 8s transport ceiling too.
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
			return
		case <-time.After(9 * time.Second):
		}
		headers(w)
		json.NewEncoder(w).Encode(response())
	})
	started := time.Now()
	if _, err := c.Embed(context.Background(), input()); err != nil || time.Since(started) < 9*time.Second || time.Since(started) >= 10*time.Second {
		t.Fatal("query clipped by old transport ceiling", err)
	}
}

// Document20 must survive the former 11-second shared transport ceiling.
func TestApprovedDocumentWaitBeyondOldTransport(t *testing.T) {
	c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
			return
		case <-time.After(12 * time.Second):
		}
		headers(w)
		json.NewEncoder(w).Encode(response())
	})
	request := input()
	request.Purpose = "document"
	request.Inputs = []string{"title\nsource"}
	started := time.Now()
	if _, err := c.Embed(context.Background(), request); err != nil || time.Since(started) < 12*time.Second || time.Since(started) >= 20*time.Second {
		t.Fatal("document clipped by old transport", err)
	}
}
