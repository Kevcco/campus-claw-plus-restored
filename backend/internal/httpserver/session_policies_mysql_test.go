package httpserver_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func testSessionPolicies(t *testing.T, ctx context.Context, db *sql.DB) {
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	password := "test-only-session-password"
	hash, e := identity.HashPassword(password)
	if e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO users(id,username,password_hash,role) VALUES(20000,'session-own',?,'teacher'),(20001,'session-other',?,'student')", hash, hash)
	exec("INSERT INTO class_memberships(user_id,class_id) VALUES(20000,1),(20000,2),(20001,1)")
	now := time.Now().UTC().Truncate(time.Millisecond)
	start := now
	clock := func() time.Time { return now }
	origin := "https://campus.test"
	rid := strings.Repeat("9", 32)
	repo := &mysqlstore.Store{DB: db}
	legacy, _ := identity.New(repo, clock, origin)
	old, e := legacy.Login(ctx, "session-own", password, rid)
	if e != nil {
		t.Fatal(e)
	}
	if e = repo.InstallSessionPolicies(ctx); e != nil {
		t.Fatal(e)
	}
	var absolute time.Time
	if e = db.QueryRowContext(ctx, "SELECT absolute_expires_at FROM session_policies WHERE session_id=?", old.Body.Principal.SessionID).Scan(&absolute); e != nil {
		t.Fatal(e)
	}
	if e = repo.InstallSessionPolicies(ctx); e != nil {
		t.Fatal(e)
	}
	var repeated time.Time
	db.QueryRowContext(ctx, "SELECT absolute_expires_at FROM session_policies WHERE session_id=?", old.Body.Principal.SessionID).Scan(&repeated)
	if !absolute.Equal(repeated) || absolute.After(start.Add(7*24*time.Hour)) {
		t.Fatal("migration extended legacy session")
	}
	repo.SessionPolicies = true
	svc, e := identity.New(repo, clock, origin)
	if e != nil {
		t.Fatal(e)
	}
	svc.EnableSessionPolicies()
	if _, e = svc.Me(ctx, old.Body.AccessToken); e != nil {
		t.Fatal("migration logged out old session", e)
	}
	login := func(remember bool) identity.Issued {
		t.Helper()
		o, e := svc.LoginWithOptions(ctx, "session-own", password, rid, remember, "Mozilla Firefox/123 Windows")
		if e != nil {
			t.Fatal(e)
		}
		return o
	}
	mutate := func(o identity.Issued, action string) (identity.Issued, error) {
		csrf, _ := identity.CSRF(o.Refresh, o.Body.Principal.SessionID)
		return svc.Mutate(ctx, identity.Mutation{Action: action, Access: o.Body.AccessToken, Refresh: o.Refresh, Origin: origin, CSRF: csrf, RequestID: rid, ClassID: func() (string, error) { return "2", nil }})
	}
	ordinary := login(false)
	if ordinary.CookieMaxAge == nil || *ordinary.CookieMaxAge != 0 {
		t.Fatal("ordinary cookie persisted")
	}
	now = start.Add(8*time.Hour - time.Minute)
	ordinary, e = mutate(ordinary, "refresh")
	if e != nil {
		t.Fatal(e)
	}
	now = start.Add(8*time.Hour - time.Millisecond)
	if _, e = svc.Me(ctx, ordinary.Body.AccessToken); e != nil {
		t.Fatal("early expiry", e)
	}
	for _, delta := range []time.Duration{0, time.Millisecond} {
		now = start.Add(8*time.Hour + delta)
		if _, e = svc.Me(ctx, ordinary.Body.AccessToken); !errors.Is(e, identity.ErrUnauthenticated) {
			t.Fatal("absolute access boundary", e)
		}
		if _, e = mutate(ordinary, "refresh"); !errors.Is(e, identity.ErrUnauthenticated) {
			t.Fatal("absolute refresh boundary", e)
		}
	}
	now = start
	remembered := login(true)
	for _, day := range []int{6, 12, 18, 24, 29} {
		now = start.Add(time.Duration(day) * 24 * time.Hour)
		remembered, e = mutate(remembered, "refresh")
		if e != nil {
			t.Fatal(e)
		}
	}
	remembered, e = mutate(remembered, "switch-class")
	if e != nil {
		t.Fatal(e)
	}
	list, e := svc.Sessions(ctx, remembered.Body.AccessToken)
	if e != nil {
		t.Fatal(e)
	}
	for _, v := range list.Items {
		if v.Current && v.Absolute != start.Add(30*24*time.Hour).Format(time.RFC3339Nano) {
			t.Fatal("switch class reset absolute deadline")
		}
	}
	now = start.Add(30*24*time.Hour - time.Minute)
	remembered, e = mutate(remembered, "refresh")
	if e != nil {
		t.Fatal(e)
	}
	if *remembered.CookieMaxAge != 60 {
		t.Fatal("cookie exceeds remaining absolute lifetime")
	}
	now = start.Add(30 * 24 * time.Hour)
	if _, e = svc.Me(ctx, remembered.Body.AccessToken); !errors.Is(e, identity.ErrUnauthenticated) {
		t.Fatal("remembered absolute access accepted")
	}
	now = start
	idle := login(true)
	now = start.Add(7 * 24 * time.Hour)
	if _, e = mutate(idle, "refresh"); !errors.Is(e, identity.ErrUnauthenticated) {
		t.Fatal("idle boundary accepted")
	}
	now = start
	current := login(false)
	another := login(true)
	other, e := svc.LoginWithOptions(ctx, "session-other", password, rid, true, "untrusted\r\nkey")
	if e != nil {
		t.Fatal(e)
	}
	// Concurrent rotation retains the original one-winner rule under policies.
	race := login(true)
	var wg sync.WaitGroup
	var mu sync.Mutex
	wins, losses := 0, 0
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := mutate(race, "refresh")
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				wins++
			} else if errors.Is(err, identity.ErrUnauthenticated) {
				losses++
			} else {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if wins != 1 || losses != 1 {
		t.Fatal("rotation winner mismatch", wins, losses)
	}
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	handler := httpserver.IdentityHandler(logger, svc, repo, config.Identity{Origin: origin}, identity.NewLimiter(clock))
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	call := func(path, method string, body any, auth identity.Issued, cookie identity.Issued, want int) *http.Response {
		t.Helper()
		var raw []byte
		if body != nil {
			raw, _ = json.Marshal(body)
		}
		r, _ := http.NewRequest(method, server.URL+path, bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", origin)
		if auth.Refresh != "" {
			r.Header.Set("Authorization", "Bearer "+auth.Body.AccessToken)
		}
		if cookie.Refresh != "" {
			r.AddCookie(&http.Cookie{Name: "campus_refresh", Value: cookie.Refresh})
			csrf, _ := identity.CSRF(cookie.Refresh, cookie.Body.Principal.SessionID)
			r.Header.Set("X-CSRF-Token", csrf)
		}
		resp, err := server.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != want {
			resp.Body.Close()
			t.Fatalf("%s status=%d want=%d", path, resp.StatusCode, want)
		}
		return resp
	}
	for _, x := range []struct {
		auth, cookie identity.Issued
		pw           string
		want         int
	}{{current, current, "wrong", 403}, {current, another, password, 403}, {current, current, password, 204}} {
		r := call("/api/v1/auth/revoke-other-sessions", "POST", map[string]string{"password": x.pw}, x.auth, x.cookie, x.want)
		r.Body.Close()
		if x.want != 204 {
			if _, e = svc.Me(ctx, another.Body.AccessToken); e != nil {
				t.Fatal("rejected revoke changed sessions")
			}
		}
	}
	if _, e = svc.Me(ctx, another.Body.AccessToken); !errors.Is(e, identity.ErrUnauthenticated) {
		t.Fatal("other access retained")
	}
	if _, e = svc.GetCSRF(ctx, another.Refresh); !errors.Is(e, identity.ErrUnauthenticated) {
		t.Fatal("other refresh retained")
	}
	for _, o := range []identity.Issued{current, other} {
		if _, e = svc.Me(ctx, o.Body.AccessToken); e != nil {
			t.Fatal("wrong user/current revoked", e)
		}
	}
	r := call("/api/v1/auth/sessions", "GET", nil, current, identity.Issued{}, 200)
	raw, _ := io.ReadAll(r.Body)
	r.Body.Close()
	if bytes.Contains(raw, []byte(other.Body.Principal.SessionID)) || bytes.Contains(raw, []byte(current.Refresh)) || bytes.Contains(raw, []byte("refresh_hash")) {
		t.Fatal("session secret or user leak")
	}
	r = call("/api/v1/auth/sessions?user_id=20001", "GET", nil, current, identity.Issued{}, 400)
	r.Body.Close()

	// SM-02 regression: real classrooms retain more than 100 valid old sessions.
	for i := 0; i < 147; i++ {
		exec(`INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires,revoked)
 SELECT ?,user_id,class_id,version,security_version,UNHEX(SHA2(?,256)),refresh_expires,FALSE FROM sessions WHERE id=?`, fmt.Sprintf("%032x", 30000+i), fmt.Sprintf("pagination-fixture-%d", i), current.Body.Principal.SessionID)
	}
	if e = repo.InstallSessionPolicies(ctx); e != nil {
		t.Fatal(e)
	}
	seen := map[string]bool{}
	for page := 1; page <= 8; page++ {
		response := call(fmt.Sprintf("/api/v1/auth/sessions?page=%d", page), "GET", nil, current, identity.Issued{}, 200)
		var view identity.SessionList
		e = json.NewDecoder(response.Body).Decode(&view)
		response.Body.Close()
		if e != nil || view.Total != 148 || view.Page != page || view.PageSize != 20 || view.Current.ID != current.Body.Principal.SessionID || !view.Current.Current {
			t.Fatalf("pagination metadata page=%d total=%d error=%v", page, view.Total, e)
		}
		expected := 20
		if page == 8 {
			expected = 8
		}
		if len(view.Items) != expected {
			t.Fatal("page size", page, len(view.Items))
		}
		for _, item := range view.Items {
			if seen[item.ID] || item.ID == other.Body.Principal.SessionID {
				t.Fatal("duplicate or foreign session")
			}
			seen[item.ID] = true
		}
	}
	if len(seen) != 148 || !seen[current.Body.Principal.SessionID] {
		t.Fatal("missing sessions")
	}
	response := call("/api/v1/auth/sessions?page=9", "GET", nil, current, identity.Issued{}, 200)
	var empty identity.SessionList
	e = json.NewDecoder(response.Body).Decode(&empty)
	response.Body.Close()
	if e != nil || len(empty.Items) != 0 || empty.Total != 148 || !empty.Current.Current {
		t.Fatal("empty page lost current session")
	}
	for _, query := range []string{"?page=0", "?page=01", "?page=2&page=3", "?page_size=100", "?page=10001", "?page=1&user_id=20001"} {
		call("/api/v1/auth/sessions"+query, "GET", nil, current, identity.Issued{}, 400).Body.Close()
	}
	call("/api/v1/auth/revoke-other-sessions", "POST", map[string]string{"password": password}, current, current, 204).Body.Close()
	remaining, e := svc.Sessions(ctx, current.Body.AccessToken)
	if e != nil || remaining.Total != 1 || len(remaining.Items) != 1 {
		t.Fatal("bulk revoke did not preserve exactly current session", e)
	}
	if _, e = svc.Me(ctx, other.Body.AccessToken); e != nil {
		t.Fatal("pagination revoke crossed account", e)
	}
	// New login requires the explicit bool; the original closed request rejects it.
	r = call("/api/v1/auth/login-with-options", "POST", map[string]any{"username": "session-other", "password": password}, identity.Issued{}, identity.Issued{}, 400)
	r.Body.Close()
	server.Close()
	server = httptest.NewTLSServer(httpserver.IdentityHandler(logger, svc, repo, config.Identity{Origin: origin}, identity.NewLimiter(clock)))
	defer server.Close()
	for i := 0; i < 10; i++ {
		path := "/api/v1/auth/login"
		body := map[string]any{"username": "rate-limit-only", "password": "wrong"}
		if i%2 == 1 {
			path += "-with-options"
			body["remember_device"] = false
		}
		r = call(path, "POST", body, identity.Issued{}, identity.Issued{}, 401)
		r.Body.Close()
	}
	r = call("/api/v1/auth/login-with-options", "POST", map[string]any{"username": "rate-limit-only", "password": "wrong", "remember_device": true}, identity.Issued{}, identity.Issued{}, 429)
	r.Body.Close()
	if e = repo.CheckSessionPolicies(ctx); e != nil {
		t.Fatal(e)
	}
	t.Log("Session policy: exact 8h/7d/30d, repeat migration, rotation, shared limiter, password reauth and owner isolation passed")
}
