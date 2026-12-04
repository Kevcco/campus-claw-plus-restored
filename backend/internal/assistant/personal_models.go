package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// PersonalModel contains only metadata. Keys and ciphertext never enter public JSON.
type PersonalModel struct {
	Purpose    string `json:"purpose"`
	Version    int    `json:"version"`
	Endpoint   string `json:"endpoint"`
	Model      string `json:"model"`
	HasKey     bool   `json:"has_key"`
	Enabled    bool   `json:"enabled"`
	TestState  string `json:"test_state"`
	Dimensions int    `json:"dimensions"`
	Compatible bool   `json:"compatible"`
}
type PersonalModelSave struct {
	Purpose  string  `json:"purpose"`
	Version  *int    `json:"version"`
	Endpoint string  `json:"endpoint"`
	Model    string  `json:"model"`
	Key      *string `json:"api_key"`
}

func ModelPurpose(s string) bool { return s == "chat" || s == "vision" || s == "embedding" }
func modelScope(owner string, m PersonalModel) string {
	b, _ := json.Marshal([]any{"personal-model-v1", owner, m.Purpose, m.Endpoint, m.Model, m.Version})
	return string(b)
}
func validModelSave(in PersonalModelSave) bool {
	if !ModelPurpose(in.Purpose) || in.Version == nil || *in.Version < 0 || *in.Version >= 2147483647 || in.Model != strings.TrimSpace(in.Model) || utf8.RuneCountInString(in.Model) < 1 || utf8.RuneCountInString(in.Model) > 200 {
		return false
	}
	for _, r := range in.Model {
		if r < 33 || r == 127 {
			return false
		}
	}
	u, e := externalmcp.ParseURL(in.Endpoint)
	if e != nil || u.ForceQuery || u.RawPath != "" || strings.Contains(u.Path, "..") || strings.ContainsAny(in.Endpoint, "\\\r\n\t") || strings.HasSuffix(in.Endpoint, "/") {
		return false
	}
	return in.Key == nil || (externalmcp.Credential{Mode: "bearer", Secret: *in.Key}).Valid()
}
func (s Store) PersonalModels(ctx context.Context, p identity.Principal) ([]PersonalModel, error) {
	if _, e := s.Profile(ctx, p); e != nil {
		return nil, e
	}
	out := make([]PersonalModel, 0, 3)
	for _, purpose := range []string{"chat", "vision", "embedding"} {
		m, _, e := s.personalModel(ctx, p, purpose, false)
		if e != nil {
			return nil, e
		}
		out = append(out, m)
	}
	return out, nil
}
func (s Store) personalModel(ctx context.Context, p identity.Principal, purpose string, secret bool) (PersonalModel, []byte, error) {
	m := PersonalModel{Purpose: purpose, TestState: "untested"}
	var raw []byte
	if !ModelPurpose(purpose) {
		return m, nil, identity.ErrInvalid
	}
	if _, e := s.Profile(ctx, p); e != nil {
		return m, nil, e
	}
	field := "OCTET_LENGTH(credential)>0"
	if secret {
		field = "credential"
	}
	row := s.DB.QueryRowContext(ctx, `SELECT version,endpoint,model,enabled,test_state,dimensions,`+field+` FROM personal_model_configs WHERE user_id=? AND purpose=? AND `+active, append([]any{p.UserID, purpose}, scope(p)[2:]...)...)
	var e error
	if secret {
		e = row.Scan(&m.Version, &m.Endpoint, &m.Model, &m.Enabled, &m.TestState, &m.Dimensions, &raw)
		m.HasKey = len(raw) > 0
	} else {
		e = row.Scan(&m.Version, &m.Endpoint, &m.Model, &m.Enabled, &m.TestState, &m.Dimensions, &m.HasKey)
	}
	if errors.Is(e, sql.ErrNoRows) {
		return m, nil, nil
	}
	return m, raw, e
}
func (s Store) SavePersonalModel(ctx context.Context, p identity.Principal, in PersonalModelSave, vault *externalmcp.Vault) (PersonalModel, error) {
	if !validModelSave(in) {
		return PersonalModel{}, identity.ErrInvalid
	}
	old, raw, e := s.personalModel(ctx, p, in.Purpose, true)
	if e != nil {
		return old, e
	}
	if old.Version != *in.Version {
		return old, identity.ErrConflict
	}
	var key externalmcp.Credential
	if in.Key == nil {
		if !old.HasKey || old.Endpoint != in.Endpoint || old.Model != in.Model {
			return old, identity.ErrInvalid
		}
		key, e = vault.Open(raw, modelScope(p.UserID, old))
		if e != nil {
			return old, identity.ErrUnavailable
		}
	} else {
		key = externalmcp.Credential{Mode: "bearer", Secret: *in.Key}
	}
	next := PersonalModel{Purpose: in.Purpose, Version: old.Version + 1, Endpoint: in.Endpoint, Model: in.Model, HasKey: true, TestState: "untested"}
	encrypted, e := vault.Seal(key, modelScope(p.UserID, next))
	if e != nil {
		return old, identity.ErrUnavailable
	}
	var result sql.Result
	if old.Version == 0 {
		result, e = s.DB.ExecContext(ctx, `INSERT IGNORE INTO personal_model_configs(user_id,purpose,version,endpoint,model,credential) SELECT ?,?,?,?,?,? WHERE `+active, append([]any{p.UserID, next.Purpose, next.Version, next.Endpoint, next.Model, encrypted}, scope(p)[2:]...)...)
	} else {
		result, e = s.DB.ExecContext(ctx, `UPDATE personal_model_configs SET version=?,endpoint=?,model=?,credential=?,enabled=FALSE,test_state='untested',dimensions=0 WHERE user_id=? AND purpose=? AND version=? AND `+active, append([]any{next.Version, next.Endpoint, next.Model, encrypted, p.UserID, next.Purpose, old.Version}, scope(p)[2:]...)...)
	}
	if e != nil {
		return old, e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		e = identity.ErrConflict
	}
	return next, e
}

// Every mutation advances the encrypted version, including disable/delete. A
// delayed successful test cannot resurrect a replaced or revoked credential.
func (s Store) ChangePersonalModel(ctx context.Context, p identity.Principal, old PersonalModel, vault *externalmcp.Vault, state string, enabled, remove bool, dimensions int) (PersonalModel, error) {
	current, raw, e := s.personalModel(ctx, p, old.Purpose, true)
	if e != nil {
		return current, e
	}
	if current.Version != old.Version || !current.HasKey {
		return current, identity.ErrConflict
	}
	key, e := vault.Open(raw, modelScope(p.UserID, current))
	if e != nil {
		return current, identity.ErrUnavailable
	}
	next := current
	next.Version++
	next.Enabled = enabled
	next.TestState = state
	next.Dimensions = dimensions
	if next.Version >= 2147483647 {
		return current, identity.ErrConflict
	}
	var encrypted []byte
	if remove {
		next.HasKey = false
		next.Endpoint = ""
		next.Model = ""
		next.TestState = "deleted"
		next.Enabled = false
		next.Dimensions = 0
		encrypted = []byte{}
	} else {
		encrypted, e = vault.Seal(key, modelScope(p.UserID, next))
		if e != nil {
			return current, identity.ErrUnavailable
		}
	}
	result, e := s.DB.ExecContext(ctx, `UPDATE personal_model_configs SET version=?,endpoint=?,model=?,credential=?,enabled=?,test_state=?,dimensions=? WHERE user_id=? AND purpose=? AND version=? AND `+active, append([]any{next.Version, next.Endpoint, next.Model, encrypted, next.Enabled, next.TestState, next.Dimensions, p.UserID, old.Purpose, old.Version}, scope(p)[2:]...)...)
	if e != nil {
		return current, e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		e = identity.ErrConflict
	}
	return next, e
}
