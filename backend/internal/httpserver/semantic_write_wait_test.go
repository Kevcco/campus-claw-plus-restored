package httpserver

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
	"time"
)

type semanticDeadlineWriter struct {
	*httptest.ResponseRecorder
	writeDeadline time.Time
}

func (w *semanticDeadlineWriter) SetWriteDeadline(d time.Time) error { w.writeDeadline = d; return nil }
func (w *semanticDeadlineWriter) SetReadDeadline(d time.Time) error  { return nil }
func TestApprovedSemanticWriteDeadlineKeepsContextAndShortCaller(t *testing.T) {
	for _, short := range []bool{false, true} {
		r := httptest.NewRequest("GET", "/api/v1/document-search?mode=vector&q=synthetic", nil)
		if short {
			ctx, cancel := context.WithTimeout(r.Context(), 100*time.Millisecond)
			defer cancel()
			r = r.WithContext(ctx)
		}
		w := &semanticDeadlineWriter{ResponseRecorder: httptest.NewRecorder()}
		rr, cancel := semanticRequest(w, r)
		defer cancel()
		d, ok := rr.Context().Deadline()
		if !ok || time.Until(d) > 11*time.Second || short && time.Until(d) > 100*time.Millisecond {
			t.Fatal("application deadline expanded")
		}
		if !w.writeDeadline.Equal(d.Add(time.Second)) {
			t.Fatal("semantic socket write clipped before approved context")
		}
	}
}
func TestApprovedSemanticWireSurvivesGlobalTenSecondCutoff(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	handler := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r, cancel := semanticRequest(w, r)
		defer cancel()
		select {
		case <-r.Context().Done():
			t.Error("search deadline clipped")
			return
		case <-time.After(10250 * time.Millisecond):
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"transport_probe":"complete"}`))
	}))
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Serve(ctx, listener, handler, logger) }()
	defer func() {
		cancel()
		if err := <-done; err != nil {
			t.Error(err)
		}
	}()
	client := http.Client{Timeout: 11 * time.Second}
	started := time.Now()
	response, err := client.Get("http://" + listener.Addr().String() + "/api/v1/document-search?mode=vector&q=synthetic")
	if err != nil {
		t.Fatal("approved search lost at global10s write cutoff", err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil || response.StatusCode != 200 || string(body) != `{"transport_probe":"complete"}` || !regexp.MustCompile(`^[a-f0-9]{32}$`).MatchString(response.Header.Get("X-Request-ID")) || time.Since(started) >= 11*time.Second {
		t.Fatal("complete bounded correlated response", err, response.StatusCode)
	}
}
