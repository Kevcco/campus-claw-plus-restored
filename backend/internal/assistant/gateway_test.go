package assistant

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
)

func TestGatewayPrivateFrames(t *testing.T) {
	for _, tc := range []struct {
		name, body    string
		status        int
		first, second string
		wantError     error
	}{
		{"settled", "{\"kind\":\"token\",\"text\":\"答\"}\n{\"kind\":\"done\",\"usage\":{\"input_tokens\":12,\"output_tokens\":4}}\n", 200, "token", "done", nil},
		{"unknown", "{\"kind\":\"done\",\"usage\":null}\n", 200, "done", "", nil},
		{"budget", "{}", 429, "", "", ErrBudget},
		{"transport EOF", "", 200, "", "", ErrInterrupted},
		{"deadline", "{\"kind\":\"timeout\"}\n", 200, "", "", context.DeadlineExceeded},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "POST" || r.URL.Path != "/internal/generations" || r.Header.Get("Authorization") != "Bearer fixture" {
					t.Error("unexpected private request")
				}
				w.Header().Set("Content-Type", "application/x-ndjson")
				w.WriteHeader(tc.status)
				fmt.Fprint(w, tc.body)
			}))
			defer s.Close()
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			g := NewGateway(config.Semantic{URL: s.URL, Token: "fixture"})
			stream, err := g.Open(ctx, Input{Purpose: "materials_question"})
			if tc.status != 200 {
				if !errors.Is(err, tc.wantError) {
					t.Fatalf("%v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			defer stream.Close()
			event, err := stream.Next(ctx)
			if event.Kind != tc.first || !errors.Is(err, tc.wantError) {
				t.Fatalf("%+v %v", event, err)
			}
			if tc.second != "" {
				event, err = stream.Next(ctx)
				if err != nil || event.Kind != tc.second || event.Usage == nil || event.Usage.Input != 12 || event.Usage.Output != 4 {
					t.Fatalf("%+v %v", event, err)
				}
			}
		})
	}
}

func TestGatewayCancelClosesRequest(t *testing.T) {
	closed := make(chan struct{})
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/x-ndjson")
		w.WriteHeader(200)
		_ = http.NewResponseController(w).Flush()
		select {
		case <-r.Context().Done():
			close(closed)
		case <-time.After(2 * time.Second):
		}
	}))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	stream, err := NewGateway(config.Semantic{URL: s.URL, Token: "fixture"}).Open(ctx, Input{})
	if err != nil {
		t.Fatal(err)
	}
	cancel()
	defer stream.Close()
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("cancel did not reach private gateway")
	}
}
