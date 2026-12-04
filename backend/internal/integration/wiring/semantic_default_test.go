//go:build integration && semanticdefault

package wiring

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"os"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

// DI-SC-20/23/24: real default Nginx/server/MySQL, empty authorized class.
// Rebuilding zero sources must never dispatch a provider request.
func TestSemanticDefaultProduction(t *testing.T) {
	ca, e := os.ReadFile("/fixtures/ca.pem")
	if e != nil {
		t.Fatal("CA missing")
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(ca) {
		t.Fatal("CA invalid")
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}}
	defer transport.CloseIdleConnections()
	type actor struct {
		client *http.Client
		token  string
	}
	newActor := func() actor {
		jar, _ := cookiejar.New(nil)
		return actor{client: &http.Client{Timeout: 4 * time.Second, Transport: transport, Jar: jar}}
	}
	call := func(a actor, method, path, key string, body []byte, want int) []byte {
		t.Helper()
		r, _ := http.NewRequest(method, "https://campus.test"+path, bytes.NewReader(body))
		r.Header.Set("Origin", "https://campus.test")
		if a.token != "" {
			r.Header.Set("Authorization", "Bearer "+a.token)
		}
		if key != "" {
			r.Header.Set("Idempotency-Key", key)
		}
		if body != nil {
			r.Header.Set("Content-Type", "application/json")
		}
		response, err := a.client.Do(r)
		if err != nil {
			t.Fatal("trusted semantic HTTPS unavailable")
		}
		defer response.Body.Close()
		raw, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
		if err != nil || response.StatusCode != want {
			t.Fatalf("semantic HTTPS %s %s status%d want%d", method, path, response.StatusCode, want)
		}
		if response.Header.Get("Cache-Control") != "no-store" || len(response.Header.Get("X-Request-ID")) != 32 {
			t.Fatal("private semantic headers")
		}
		if want == 202 {
			var receipt semantic.Accepted
			if json.Unmarshal(raw, &receipt) != nil || response.Header.Get("Location") != receipt.StatusURL {
				t.Fatal("original semantic receipt location")
			}
		}
		return raw
	}
	var seed struct {
		Users []struct{ Username, Password string }
	}
	raw, e := os.ReadFile("/fixtures/document-seed.json")
	if e != nil || json.Unmarshal(raw, &seed) != nil {
		t.Fatal("owned actor seed missing")
	}
	login := func(name string) actor {
		t.Helper()
		a := newActor()
		for _, u := range seed.Users {
			if u.Username == name {
				body, _ := json.Marshal(map[string]string{"username": u.Username, "password": u.Password})
				var session struct {
					Token string `json:"access_token"`
				}
				if json.Unmarshal(call(a, "POST", "/api/v1/auth/login", "", body, 200), &session) != nil || session.Token == "" {
					t.Fatal("semantic login")
				}
				a.token = session.Token
				return a
			}
		}
		t.Fatal("semantic actor missing")
		return a
	}
	teacher, student, other := login("semantic-empty-teacher"), login("semantic-empty-student"), login("semantic-other-teacher")
	call(newActor(), "GET", "/api/v1/document-index", "", nil, 401)
	call(student, "GET", "/api/v1/document-index", "", nil, 403)
	call(student, "POST", "/api/v1/document-index/rebuilds", "semantic-student-denied", []byte(`{"force":false,"retry_job_id":null}`), 403)
	phase := os.Getenv("SEMANTIC_DEFAULT_STAGE")
	type proof struct {
		Accepted json.RawMessage
		Phases   []string
	}
	var state proof
	statePath := "/fixtures/semantic-default-proof.json"
	raw, e = os.ReadFile(statePath)
	if e != nil || json.Unmarshal(raw, &state) != nil {
		t.Fatal("owned semantic proof missing")
	}
	for _, p := range state.Phases {
		if p == phase {
			t.Fatal("duplicate semantic phase")
		}
	}
	var accepted semantic.Accepted
	if phase == "main" {
		var initial semantic.IndexStatus
		if json.Unmarshal(call(teacher, "GET", "/api/v1/document-index", "", nil, 200), &initial) != nil || initial.State != "empty" || initial.ProfileID != semantic.ProfileID || initial.Job != nil {
			t.Fatal("empty current semantic index")
		}
		for _, mode := range []string{"vector", "hybrid"} {
			call(teacher, "GET", "/api/v1/document-search?mode="+mode+"&q=empty", "", nil, 503)
		}
		key := "semantic-default-empty-rebuild"
		body := []byte(`{"force":false,"retry_job_id":null}`)
		state.Accepted = call(teacher, "POST", "/api/v1/document-index/rebuilds", key, body, 202)
		if json.Unmarshal(state.Accepted, &accepted) != nil || !semantic.ValidAccepted(state.Accepted, accepted.JobID) {
			t.Fatal("semantic accepted")
		}
		if !bytes.Equal(call(teacher, "POST", "/api/v1/document-index/rebuilds", key, body, 202), state.Accepted) {
			t.Fatal("semantic original receipt replay")
		}
	} else if phase != "persist" && phase != "rebuilt" {
		t.Fatal("unknown semantic phase")
	}
	if json.Unmarshal(state.Accepted, &accepted) != nil || !semantic.ValidAccepted(state.Accepted, accepted.JobID) {
		t.Fatal("persisted receipt missing")
	}
	call(other, "GET", accepted.StatusURL, "", nil, 404)
	deadline := time.Now().Add(5 * time.Second)
	for {
		var status semantic.IndexStatus
		if json.Unmarshal(call(teacher, "GET", accepted.StatusURL, "", nil, 200), &status) != nil {
			t.Fatal("semantic status invalid")
		}
		if status.State == "ready" && status.Job != nil && status.Job.ID == accepted.JobID && status.Job.State == "succeeded" && status.Job.Total != nil && *status.Job.Total == 0 && status.Job.Processed == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("zero-source semantic build did not complete")
		}
		time.Sleep(100 * time.Millisecond)
	}
	call(teacher, "GET", "/api/v1/document-search?mode=keyword&q=empty", "", nil, 200)
	state.Phases = append(state.Phases, phase)
	raw, _ = json.Marshal(state)
	if os.WriteFile(statePath, raw, 0600) != nil {
		t.Fatal("semantic proof write")
	}
	t.Log("DI-SC-20/23/24 default HTTPS empty index rebuild, original receipt, role/class isolation and persistence passed: " + phase)
}
