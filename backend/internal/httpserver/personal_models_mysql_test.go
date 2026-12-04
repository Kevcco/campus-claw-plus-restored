package httpserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

func testPersonalModels(t *testing.T, s assistant.Store) {
	ctx := context.Background()
	for _, q := range []string{
		"INSERT INTO users(id,username,password_hash,role) VALUES (101,'pm-student-a','fixture','student'),(102,'pm-student-b','fixture','student'),(103,'pm-teacher','fixture','teacher')",
		"INSERT INTO class_memberships(user_id,class_id) VALUES(101,1),(102,1),(103,1)",
		"INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(REPEAT('a',32),101,1,1,1,UNHEX(REPEAT('aa',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),(REPEAT('b',32),102,1,1,1,UNHEX(REPEAT('bb',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),(REPEAT('c',32),103,1,1,1,UNHEX(REPEAT('cc',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)",
	} {
		if _, e := s.DB.ExecContext(ctx, q); e != nil {
			t.Fatal(e)
		}
	}
	actors := []identity.Principal{{UserID: "101", ClassID: "1", Role: "student", SessionID: strings.Repeat("a", 32), SessionVersion: 1}, {UserID: "102", ClassID: "1", Role: "student", SessionID: strings.Repeat("b", 32), SessionVersion: 1}, {UserID: "103", ClassID: "1", Role: "teacher", SessionID: strings.Repeat("c", 32), SessionVersion: 1}}
	vault, _ := externalmcp.NewVault(bytes.Repeat([]byte{29}, 32))
	models := map[string]assistant.PersonalModel{}
	for i, p := range actors {
		v := 0
		key := "private-fixture-" + p.UserID
		m, e := s.SavePersonalModel(ctx, p, assistant.PersonalModelSave{Purpose: "chat", Version: &v, Endpoint: "https://provider.example/v1", Model: "model", Key: &key}, vault)
		if e != nil {
			t.Fatal(e)
		}
		rows, e := s.PersonalModels(ctx, p)
		if e != nil || len(rows) != 3 || rows[0].Version != 1 || !rows[0].HasKey {
			t.Fatal("metadata", e)
		}
		public, _ := json.Marshal(rows)
		if bytes.Contains(public, []byte(key)) || bytes.Contains(public, []byte("credential")) {
			t.Fatal("secret in response")
		}
		var raw []byte
		if e = s.DB.QueryRowContext(ctx, "SELECT credential FROM personal_model_configs WHERE user_id=? AND purpose='chat'", p.UserID).Scan(&raw); e != nil || bytes.Contains(raw, []byte(key)) {
			t.Fatal("plaintext at rest", e)
		}
		models[p.UserID] = m
		if i == 0 {
			for _, other := range actors[1:] {
				rows, e = s.PersonalModels(ctx, other)
				if e != nil || rows[0].HasKey {
					t.Fatal("cross account visible", e)
				}
			}
		}
	}
	p := actors[0]
	old := models[p.UserID]
	v := old.Version
	if _, e := s.SavePersonalModel(ctx, p, assistant.PersonalModelSave{Purpose: "chat", Version: &v, Endpoint: "https://changed.example/v1", Model: "model"}, vault); !errors.Is(e, identity.ErrInvalid) {
		t.Fatal("old key moved", e)
	}
	var accepted atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, e := s.SavePersonalModel(ctx, p, assistant.PersonalModelSave{Purpose: "chat", Version: &v, Endpoint: old.Endpoint, Model: old.Model}, vault)
			if e == nil {
				accepted.Add(1)
			} else if !errors.Is(e, identity.ErrConflict) {
				t.Error(e)
			}
		}()
	}
	wg.Wait()
	if accepted.Load() != 1 {
		t.Fatal("CAS did not reject stale writer")
	}
	var sends, platform atomic.Int32
	state := "ready"
	includeUsage := true
	var sentKey string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/internal/personal-model" {
			platform.Add(1)
			w.WriteHeader(503)
			return
		}
		sends.Add(1)
		raw, _ := io.ReadAll(r.Body)
		var data struct {
			Config struct {
				Key string `json:"api_key"`
			} `json:"config"`
		}
		_ = json.Unmarshal(raw, &data)
		sentKey = data.Config.Key
		w.Header().Set("Content-Type", "application/json")
		response := map[string]any{"state": state, "text": "回答", "model": "model"}
		if includeUsage {
			response["usage"] = map[string]int{"input_tokens": 5, "output_tokens": 2}
		}
		_ = json.NewEncoder(w).Encode(response)
	}))
	defer server.Close()
	gateway := assistant.NewGateway(config.Semantic{URL: server.URL})
	gateway.Personal = &s
	gateway.Vault = vault
	for _, actor := range []identity.Principal{p, actors[2]} {
		rows, e := s.PersonalModels(ctx, actor)
		if e != nil {
			t.Fatal(e)
		}
		m, e := s.ChangePersonalModel(ctx, actor, rows[0], vault, "ready", false, false, 0)
		if e != nil {
			t.Fatal(e)
		}
		m, e = s.ChangePersonalModel(ctx, actor, m, vault, "ready", true, false, 0)
		if e != nil {
			t.Fatal(e)
		}
		models[actor.UserID] = m
	}
	input := assistant.Input{Attempt: strings.Repeat("1", 32), Purpose: "materials_question", Question: "test", Sources: []string{"source"}}
	stream, e := gateway.Open(identity.WithModelPrincipal(ctx, p), input)
	if e != nil {
		t.Fatal(e)
	}
	defer stream.Close()
	if event, e := stream.Next(ctx); e != nil || event.Text != "回答" || sentKey != "private-fixture-101" {
		t.Fatal("wrong online owner", e)
	}
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e == nil || sends.Load() != 1 {
		t.Fatal("attempt replayed")
	}
	state = "auth_failed"
	input.Attempt = strings.Repeat("2", 32)
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e == nil || platform.Load() != 0 {
		t.Fatal("personal failure fell back")
	}
	state = "ready"
	includeUsage = false
	input.Attempt = strings.Repeat("6", 32)
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e != nil {
		t.Fatal("missing usage must remain usable but unknown", e)
	}
	var receipt string
	if e = s.DB.QueryRowContext(ctx, "SELECT state FROM personal_model_attempts WHERE user_id=101 AND attempt_id=?", input.Attempt).Scan(&receipt); e != nil || receipt != "unknown" {
		t.Fatal("missing usage not retained", receipt, e)
	}
	sentBefore := sends.Load()
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e == nil || sends.Load() != sentBefore {
		t.Fatal("unknown replayed")
	}
	includeUsage = true
	gateway.Vault = nil
	input.Attempt = strings.Repeat("7", 32)
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e == nil || sends.Load() != sentBefore || platform.Load() != 0 {
		t.Fatal("missing encryption key fell back")
	}
	gateway.Vault = vault

	// PMC-03/05: a real HTTP dispatch interrupted after receipt stays unknown;
	// a fresh gateway instance must not resend the durable attempt.
	reached := make(chan struct{})
	release := make(chan struct{})
	var interruptedSends atomic.Int32
	interrupted := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { interruptedSends.Add(1); close(reached); <-release }))
	blocked := assistant.NewGateway(config.Semantic{URL: interrupted.URL})
	blocked.Personal = &s
	blocked.Vault = vault
	interruptedCtx, cancel := context.WithCancel(identity.WithModelPrincipal(ctx, p))
	input.Attempt = strings.Repeat("8", 32)
	completed := make(chan error, 1)
	go func() { _, err := blocked.Open(interruptedCtx, input); completed <- err }()
	<-reached
	cancel()
	if err := <-completed; err == nil {
		t.Fatal("interrupted call succeeded")
	}
	close(release)
	interrupted.Close()
	var interruptedState string
	if err := s.DB.QueryRowContext(ctx, "SELECT state FROM personal_model_attempts WHERE user_id=101 AND attempt_id=?", input.Attempt).Scan(&interruptedState); err != nil || interruptedState != "unknown" {
		t.Fatal("interruption lost", err, interruptedState)
	}
	recovered := assistant.NewGateway(config.Semantic{URL: server.URL})
	recovered.Personal = &s
	recovered.Vault = vault
	beforeRecovery := sends.Load()
	if _, err := recovered.Open(identity.WithModelPrincipal(ctx, p), input); err == nil || sends.Load() != beforeRecovery || interruptedSends.Load() != 1 {
		t.Fatal("recovered unknown was resent")
	}
	teacher := actors[2]
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	if e = assistant.BindPersonalJob(ctx, tx, "grading", "981", teacher.UserID, []string{"chat", "vision"}); e != nil {
		t.Fatal(e)
	}
	versions, e := assistant.LoadPersonalJob(ctx, tx, "grading", "981", teacher.UserID, []string{"chat", "vision"})
	if e != nil {
		t.Fatal(e)
	}
	if e = tx.Commit(); e != nil {
		t.Fatal(e)
	}
	jobCtx := identity.WithModelJob(ctx, teacher.UserID, "1", versions)
	input.Attempt = strings.Repeat("3", 32)
	if _, e = gateway.Open(jobCtx, input); e != nil || sentKey != "private-fixture-103" {
		t.Fatal("grading did not use teacher", e)
	}
	if _, e = s.ChangePersonalModel(ctx, teacher, models[teacher.UserID], vault, "ready", false, false, 0); e != nil {
		t.Fatal(e)
	}
	before := sends.Load()
	input.Attempt = strings.Repeat("4", 32)
	if _, e = gateway.Open(jobCtx, input); e == nil || sends.Load() != before || platform.Load() != 0 {
		t.Fatal("revoked job dispatched or fell back")
	}
	// Swap ciphertext between accounts: neither a valid session nor enable flag can decrypt it.
	var original []byte
	_ = s.DB.QueryRowContext(ctx, "SELECT credential FROM personal_model_configs WHERE user_id=101 AND purpose='chat'").Scan(&original)
	_, e = s.DB.ExecContext(ctx, "UPDATE personal_model_configs a JOIN personal_model_configs b ON b.user_id=102 AND b.purpose='chat' SET a.credential=b.credential WHERE a.user_id=101 AND a.purpose='chat'")
	if e != nil {
		t.Fatal(e)
	}
	input.Attempt = strings.Repeat("5", 32)
	if _, e = gateway.Open(identity.WithModelPrincipal(ctx, p), input); e == nil || sends.Load() != before {
		t.Fatal("copied ciphertext usable")
	}
	if _, e = s.DB.ExecContext(ctx, "UPDATE personal_model_configs SET credential=? WHERE user_id=101 AND purpose='chat'", original); e != nil {
		t.Fatal(e)
	}
	m, e := s.ChangePersonalModel(ctx, p, models[p.UserID], vault, "deleted", false, true, 0)
	if e != nil || m.HasKey || m.Enabled || m.Endpoint != "" {
		t.Fatal("delete failed", e)
	}
	var count int
	if e = s.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM personal_model_attempts WHERE state='completed' AND input_tokens=5 AND output_tokens=2").Scan(&count); e != nil || count != 2 {
		t.Fatal("usage receipts", count, e)
	}
}
