package httpserver

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type demoFake struct {
	calls      int
	account    DemoAccount
	err        error
	wrongClass bool
}

func (s *demoFake) LoginWithOptions(_ context.Context, u, p, r string, remember bool, agent string) (identity.Issued, error) {
	s.calls++
	if u != s.account.Username || p != s.account.Password || r == "" {
		panic("ordinary credentials and request ID required")
	}
	class := s.account.ClassID
	if s.wrongClass {
		class = "3"
	}
	return identity.Issued{Body: identity.AuthSession{AccessToken: "demo-access-fixture", TokenType: "Bearer", ExpiresIn: 900, Principal: identity.Principal{Role: s.account.Role, ClassID: class}}, Refresh: "demo-refresh-fixture"}, s.err
}
func demoFixture() (http.Handler, *demoFake) {
	a := DemoAccount{Alias: "student", Username: "seed-student", Password: "synthetic-demo-password", Role: "student", ClassID: "1"}
	f := &demoFake{account: a}
	h := DemoLoginHandler(slog.New(slog.NewJSONHandler(io.Discard, nil)), f, config.Identity{Origin: "https://localhost:4443"}, identity.NewLimiter(nil), []DemoAccount{a}, http.NotFoundHandler())
	return h, f
}
func demoRequest(method, path, body string) *http.Request {
	r := httptest.NewRequest(method, "https://localhost:4443"+path, strings.NewReader(body))
	r.Header.Set("Origin", "https://localhost:4443")
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	r.Header.Set("X-Demo-Login", "1")
	r.Header.Set("Content-Type", "application/json")
	return r
}
func TestDemoLoginBoundaries(t *testing.T) {
	body := `{"alias":"student","remember_device":false}`
	for _, tc := range []struct {
		name   string
		change func(*http.Request)
		status int
	}{
		{"normal", func(r *http.Request) {}, 200},
		{"cross origin", func(r *http.Request) { r.Header.Set("Origin", "https://evil.invalid") }, 403},
		{"cross site", func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }, 403},
		{"missing header", func(r *http.Request) { r.Header.Del("X-Demo-Login") }, 403},
		{"duplicate header", func(r *http.Request) { r.Header.Add("X-Demo-Login", "1") }, 403},
		{"wrong host", func(r *http.Request) { r.Host = "evil.invalid:4443" }, 403},
		{"query", func(r *http.Request) { r.URL.RawQuery = "alias=teacher" }, 400},
		{"method", func(r *http.Request) { r.Method = "GET" }, 405},
		{"media", func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") }, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h, f := demoFixture()
			r := demoRequest("POST", "/api/v1/auth/demo-login", body)
			tc.change(r)
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("status %d want %d", w.Code, tc.status)
			}
			if tc.status != 200 && f.calls != 0 {
				t.Fatal("rejected request reached authentication")
			}
			if strings.Contains(w.Body.String(), f.account.Password) || strings.Contains(w.Body.String(), f.account.Username) {
				t.Fatal("credentials disclosed")
			}
			if tc.status == 200 && (len(w.Result().Cookies()) != 1 || !w.Result().Cookies()[0].HttpOnly || !w.Result().Cookies()[0].Secure) {
				t.Fatal("ordinary secure refresh cookie missing")
			}
		})
	}
	for _, body := range []string{`{}`, `{"alias":"teacher","remember_device":false}`, `{"alias":"student","remember_device":false,"password":"extra"}`, `{"alias":"student","alias":"student","remember_device":false}`} {
		h, f := demoFixture()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, demoRequest("POST", "/api/v1/auth/demo-login", body))
		if w.Code != 400 || f.calls != 0 {
			t.Fatal("invalid body accepted")
		}
	}
}
func TestDemoDiscoveryAndAuthenticationFailures(t *testing.T) {
	h, f := demoFixture()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, demoRequest("GET", "/api/v1/auth/demo-options", ""))
	if w.Code != 200 || f.calls != 0 || strings.Contains(w.Body.String(), "password") {
		t.Fatal("discovery exposed credentials")
	}
	w = httptest.NewRecorder()
	h.ServeHTTP(w, demoRequest("GET", "/other", ""))
	if w.Code != 404 {
		t.Fatal("fallback not preserved")
	}
	for _, err := range []error{identity.ErrUnauthenticated, identity.ErrUnavailable} {
		h, f := demoFixture()
		f.err = err
		w := httptest.NewRecorder()
		h.ServeHTTP(w, demoRequest("POST", "/api/v1/auth/demo-login", `{"alias":"student","remember_device":false}`))
		if w.Code == 200 || len(w.Result().Cookies()) != 0 {
			t.Fatal("authentication failure issued cookie")
		}
	}
	h, f = demoFixture()
	f.wrongClass = true
	w = httptest.NewRecorder()
	h.ServeHTTP(w, demoRequest("POST", "/api/v1/auth/demo-login", `{"alias":"student","remember_device":false}`))
	if w.Code != 403 || len(w.Result().Cookies()) != 0 {
		t.Fatal("wrong class accepted")
	}
}
func TestDemoSharedLoginRateLimit(t *testing.T) {
	h, f := demoFixture()
	limited := false
	for i := 0; i < 40; i++ {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, demoRequest("POST", "/api/v1/auth/demo-login", `{"alias":"student","remember_device":false}`))
		if w.Code == 429 {
			limited = true
			if w.Header().Get("Retry-After") == "" {
				t.Fatal("missing retry")
			}
			break
		}
	}
	if !limited || f.calls == 40 {
		t.Fatal("no ordinary login rate limit")
	}
}
