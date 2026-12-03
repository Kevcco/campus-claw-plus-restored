package httpserver

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

type delayedSemanticModel struct{ base *semanticHTTPModel }

func (m delayedSemanticModel) Embed(ctx context.Context, in semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	select {
	case <-time.After(2200 * time.Millisecond):
		return m.base.Embed(ctx, in)
	case <-ctx.Done():
		return semantic.EmbeddingBatch{}, ctx.Err()
	}
}

func TestSemanticApprovedWaitKeepsVerifiedEmptyBodyConnectionAlive(t *testing.T) {
	for _, chunked := range []bool{false, true} {
		t.Run(map[bool]string{false: "no-body", true: "empty-chunked"}[chunked], func(t *testing.T) {
			_, repo, model, limiter, _ := semanticHTTPFixture(t, "student")
			h := SemanticHandler(slog.New(slog.NewJSONHandler(io.Discard, nil)), semanticAuthFixture{role: "student"}, &semantic.SearchService{Repo: repo, Model: delayedSemanticModel{model}}, repo, "https://campus.test", limiter, http.NotFoundHandler())
			server := httptest.NewTLSServer(h)
			defer server.Close()
			r, _ := http.NewRequest("GET", server.URL+"/api/v1/document-search?q=x&mode=vector", nil)
			r.Header.Set("Authorization", "Bearer trusted")
			if chunked {
				r.Body = io.NopCloser(strings.NewReader(""))
				r.ContentLength = -1
				r.TransferEncoding = []string{"chunked"}
			}
			client := server.Client()
			client.Timeout = 6 * time.Second
			started := time.Now()
			res, err := client.Do(r)
			if err != nil {
				t.Fatal("actual TLS request", err)
			}
			defer res.Body.Close()
			var value semantic.SearchResult
			if json.NewDecoder(res.Body).Decode(&value) != nil || res.StatusCode != 200 || len(value.Items) != 1 || model.calls != 1 {
				t.Fatal("verified empty request was canceled by background keep-alive read", res.StatusCode)
			}
			if time.Since(started) < 2*time.Second || time.Since(started) >= 6*time.Second {
				t.Fatal("approved waiting interval")
			}
		})
	}
}
