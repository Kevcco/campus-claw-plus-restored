package assistant

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

var ErrPersonalModel = identity.ErrPersonalModel
var personalAttemptID = regexp.MustCompile(`^[a-f0-9]{32}$`)

type PersonalReply struct {
	ProviderUsage json.RawMessage `json:"provider_usage,omitempty"`
	State         string          `json:"state"`
	Usage         *Usage          `json:"usage"`
	Model         string          `json:"model,omitempty"`
	Text          string          `json:"text,omitempty"`
	Vectors       [][]float64     `json:"vectors,omitempty"`
}
type PersonalCredential struct {
	Purpose  string `json:"purpose"`
	Endpoint string `json:"endpoint"`
	Model    string `json:"model"`
	Key      string `json:"api_key"`
}

// resolveModel never treats a storage/decryption error as an absent config.
func (g *Gateway) resolveModel(ctx context.Context, purpose string) (PersonalModel, string, []byte, error) {
	var empty PersonalModel
	scope, ok := identity.ModelScopeFrom(ctx)
	if !ok {
		return empty, "", nil, ErrPersonalModel
	}
	if scope.Owner == "" {
		m, raw, e := g.Personal.personalModel(ctx, scope.Principal, purpose, true)
		return m, scope.Principal.UserID, raw, e
	}
	var valid int
	e := g.Personal.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM users u JOIN class_memberships m ON m.user_id=u.id JOIN classes c ON c.id=m.class_id WHERE u.id=? AND u.enabled AND u.role='teacher' AND m.class_id=? AND m.active AND c.active`, scope.Owner, scope.Class).Scan(&valid)
	if e != nil || valid != 1 {
		return empty, "", nil, ErrPersonalModel
	}
	version, ok := scope.Versions[purpose]
	if !ok {
		return empty, "", nil, ErrPersonalModel
	}
	if version == 0 {
		return empty, scope.Owner, nil, nil
	}
	var m PersonalModel
	var raw []byte
	m.Purpose = purpose
	e = g.Personal.DB.QueryRowContext(ctx, `SELECT version,endpoint,model,enabled,test_state,dimensions,credential FROM personal_model_configs WHERE user_id=? AND purpose=?`, scope.Owner, purpose).Scan(&m.Version, &m.Endpoint, &m.Model, &m.Enabled, &m.TestState, &m.Dimensions, &raw)
	if e != nil || !m.Enabled || m.Version != version {
		return empty, "", nil, ErrPersonalModel
	}
	m.HasKey = len(raw) > 0
	return m, scope.Owner, raw, nil
}
func (g *Gateway) PersonalCall(ctx context.Context, m PersonalModel, owner, attempt, operation string, input any, test bool) (PersonalReply, error) {
	if g.Personal == nil || g.Vault == nil || !personalAttemptID.MatchString(attempt) {
		return PersonalReply{}, ErrPersonalModel
	}
	fresh, freshOwner, raw, e := g.resolveModel(ctx, m.Purpose)
	if e != nil || freshOwner != owner || fresh.Version != m.Version || !fresh.HasKey || (!test && !fresh.Enabled) {
		return PersonalReply{}, ErrPersonalModel
	}
	credential, e := g.Vault.Open(raw, modelScope(owner, fresh))
	if e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	body, e := json.Marshal(struct {
		Config PersonalCredential `json:"config"`
		Input  any                `json:"input"`
	}{PersonalCredential{m.Purpose, m.Endpoint, m.Model, credential.Secret}, input})
	if e != nil || len(body) > 32<<20 {
		return PersonalReply{}, ErrPersonalModel
	}
	defer func() {
		for i := range body {
			body[i] = 0
		}
	}()
	result, e := g.Personal.DB.ExecContext(ctx, `INSERT IGNORE INTO personal_model_attempts(user_id,attempt_id,purpose,config_version,model,operation,state) VALUES(?,?,?,?,?,?,'prepared')`, owner, attempt, m.Purpose, m.Version, m.Model, operation)
	if e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	n, e := result.RowsAffected()
	if e != nil || n != 1 {
		return PersonalReply{}, identity.ErrConflict
	}
	// Re-authorize after durable intent, immediately before dispatch.
	fresh, _, _, e = g.resolveModel(ctx, m.Purpose)
	if e != nil || fresh.Version != m.Version || (!test && !fresh.Enabled) {
		g.finishPersonal(owner, attempt, "rejected", nil, "")
		return PersonalReply{}, ErrPersonalModel
	}
	result, e = g.Personal.DB.ExecContext(ctx, `UPDATE personal_model_attempts SET state='unknown',updated_at=UTC_TIMESTAMP(3) WHERE user_id=? AND attempt_id=? AND state='prepared'`, owner, attempt)
	if e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	n, e = result.RowsAffected()
	if e != nil || n != 1 {
		return PersonalReply{}, ErrPersonalModel
	}
	req, e := http.NewRequestWithContext(ctx, "POST", g.config.URL+"/internal/personal-model", bytes.NewReader(body))
	if e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	req.GetBody = nil
	req.Header.Set("Authorization", "Bearer "+g.config.Token)
	req.Header.Set("Content-Type", "application/json")
	client := *g.http
	if tr, ok := g.http.Transport.(*http.Transport); ok {
		copy := tr.Clone()
		copy.ResponseHeaderTimeout = 0
		client.Transport = copy
		defer copy.CloseIdleConnections()
	}
	response, e := client.Do(req)
	if e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	defer response.Body.Close()
	raw, e = io.ReadAll(io.LimitReader(response.Body, (4<<20)+1))
	var reply PersonalReply
	if e != nil || response.StatusCode != 200 || len(raw) > 4<<20 || strictjson.Decode(raw, &reply) != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	if reply.Usage != nil && (reply.Usage.Input < 0 || reply.Usage.Output < 0) {
		return PersonalReply{}, ErrPersonalModel
	}
	state := "unknown"
	if reply.State == "ready" && reply.Usage != nil {
		state = "completed"
	}
	if reply.State == "auth_failed" || reply.State == "unsupported" || reply.State == "unavailable" {
		state = "failed"
	}
	if e = g.finishPersonal(owner, attempt, state, reply.Usage, reply.Model, reply.ProviderUsage); e != nil {
		return PersonalReply{}, ErrPersonalModel
	}
	if reply.State != "ready" && !test {
		return reply, ErrPersonalModel
	}
	return reply, nil
}
func (g *Gateway) finishPersonal(owner, attempt, state string, usage *Usage, model string, providerUsage ...json.RawMessage) error {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var in, out sql.NullInt64
	if usage != nil {
		in = sql.NullInt64{Int64: int64(usage.Input), Valid: true}
		out = sql.NullInt64{Int64: int64(usage.Output), Valid: true}
	}
	var provider any
	if len(providerUsage) > 0 && len(providerUsage[0]) > 0 && len(providerUsage[0]) <= 1024 {
		provider = string(providerUsage[0])
	}
	_, e := g.Personal.DB.ExecContext(ctx, `UPDATE personal_model_attempts SET state=?,input_tokens=?,output_tokens=?,provider_usage=?,model=IF(?='',model,?),updated_at=UTC_TIMESTAMP(3) WHERE user_id=? AND attempt_id=? AND state IN ('prepared','unknown')`, state, in, out, provider, model, model, owner, attempt)
	return e
}

type personalStream struct {
	reply PersonalReply
	step  int
}

func (s *personalStream) Next(ctx context.Context) (Event, error) {
	if ctx.Err() != nil {
		return Event{}, ctx.Err()
	}
	s.step++
	if s.step == 1 {
		return Event{Kind: "token", Text: s.reply.Text}, nil
	}
	if s.step == 2 {
		return Event{Kind: "done", Usage: s.reply.Usage}, nil
	}
	return Event{}, ErrInterrupted
}
func (s *personalStream) Close() error { s.reply.Text = ""; return nil }
func (g *Gateway) personalOpen(ctx context.Context, input Input) (Stream, bool, error) {
	if g.Personal == nil {
		return nil, false, nil
	}
	purpose := "chat"
	if len(input.Pages) > 0 {
		purpose = "vision"
	}
	m, owner, _, e := g.resolveModel(ctx, purpose)
	if e != nil {
		return nil, true, ErrPersonalModel
	}
	if !m.Enabled {
		return nil, false, nil
	}
	reply, e := g.PersonalCall(ctx, m, owner, input.Attempt, input.Purpose, input, false)
	if e != nil || reply.Text == "" {
		return nil, true, ErrPersonalModel
	}
	return &personalStream{reply: reply}, true, nil
}

// ModelName reports the selected account model and, when present, the actual
// model returned for this attempt. No other account metadata is exposed.
func (g *Gateway) ModelName(ctx context.Context, attempt, fallback string) string {
	if g.Personal == nil {
		return fallback
	}
	m, owner, _, e := g.resolveModel(ctx, "vision")
	if e != nil {
		return "个人视觉模型"
	}
	if !m.Enabled {
		return fallback
	}
	var actual string
	if e = g.Personal.DB.QueryRowContext(ctx, "SELECT model FROM personal_model_attempts WHERE user_id=? AND attempt_id=?", owner, attempt).Scan(&actual); e == nil && actual != "" {
		return actual
	}
	return m.Model
}
