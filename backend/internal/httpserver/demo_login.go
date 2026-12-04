package httpserver

import (
	"context"
	"encoding/json"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type DemoAccount struct {
	Alias    string `json:"alias"`
	Username string `json:"username"`
	Password string `json:"password"`
	Role     string `json:"role"`
	ClassID  string `json:"class_id"`
}

var DemoAliases = []string{"student", "student-b", "teacher", "teacher-b"}

// Enabled only by a validated, explicitly mounted local installation file.
// Passwords never enter the browser. Issuance is the ordinary identity service.
type demoAuthenticator interface {
	LoginWithOptions(context.Context, string, string, string, bool, string) (identity.Issued, error)
}

func DemoLoginHandler(logger *slog.Logger, service demoAuthenticator, cfg config.Identity, limiter *identity.Limiter, accounts []DemoAccount, next http.Handler) http.Handler {
	u, _ := url.Parse(cfg.Origin)
	entries := map[string]DemoAccount{}
	for _, account := range accounts {
		entries[account.Alias] = account
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/auth/demo-options" && r.URL.Path != "/api/v1/auth/demo-login" {
			next.ServeHTTP(w, r)
			return
		}
		Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			want := "POST"
			if r.URL.Path == "/api/v1/auth/demo-options" {
				want = "GET"
			}
			if r.Method != want {
				w.Header().Set("Allow", want)
				w.WriteHeader(405)
				return
			}
			if r.Host != u.Host || len(r.Header.Values("Sec-Fetch-Site")) != 1 || r.Header.Get("Sec-Fetch-Site") != "same-origin" || len(r.Header.Values("X-Demo-Login")) != 1 || r.Header.Get("X-Demo-Login") != "1" || (want == "POST" && (len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != cfg.Origin)) {
				writeIdentityError(w, identity.ErrForbidden)
				return
			}
			if r.URL.RawQuery != "" {
				writeIdentityError(w, identity.ErrInvalid)
				return
			}
			r, cancel := businessRequest(w, r)
			defer cancel()
			body, err := strictjson.Read(r.Body)
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			if want == "GET" {
				if len(body) != 0 {
					writeIdentityError(w, identity.ErrInvalid)
					return
				}
				json.NewEncoder(w).Encode(map[string]any{"aliases": DemoAliases})
				return
			}
			var input struct {
				Alias    string `json:"alias"`
				Remember *bool  `json:"remember_device"`
			}
			media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil || media != "application/json" || strictjson.Decode(body, &input) != nil || input.Remember == nil {
				writeIdentityError(w, identity.ErrInvalid)
				return
			}
			account, ok := entries[input.Alias]
			if !ok {
				writeIdentityError(w, identity.ErrInvalid)
				return
			}
			if allowed, retry := limiter.Allow(cfg.Source(r.RemoteAddr, r.Header.Values("X-Real-IP")), account.Username); !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retry))
				writeIdentityCode(w, 429, "RATE_LIMITED", "请稍后重试")
				return
			}
			out, err := service.LoginWithOptions(r.Context(), account.Username, account.Password, w.Header().Get("X-Request-ID"), *input.Remember, r.UserAgent())
			if err != nil {
				writeIdentityError(w, err)
				return
			}
			if out.Body.Principal.Role != account.Role || out.Body.Principal.ClassID != account.ClassID {
				writeIdentityError(w, identity.ErrForbidden)
				return
			}
			setIssuedRefresh(w, out)
			json.NewEncoder(w).Encode(out.Body)
		})).ServeHTTP(w, r)
	})
}
