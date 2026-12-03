package assistant

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"strings"
	"unicode/utf8"
)

type ExternalConnection struct {
	ID       string             `json:"id"`
	Version  int                `json:"version"`
	Name     string             `json:"name"`
	Endpoint string             `json:"endpoint"`
	AuthMode string             `json:"auth_mode"`
	State    string             `json:"state"`
	Enabled  bool               `json:"enabled"`
	Tools    []externalmcp.Tool `json:"tools"`
	Digest   string             `json:"digest"`
	Selected []string           `json:"selected"`
}
type ExternalConnectionInput struct {
	ID         string                  `json:"id"`
	Version    int                     `json:"version"`
	Name       string                  `json:"name"`
	Endpoint   string                  `json:"endpoint"`
	Credential *externalmcp.Credential `json:"credential"`
}

func connectionScope(p identity.Principal, id string) string {
	return "user:" + p.UserID + "/class:" + p.ClassID + "/connection:" + id
}
func (s Store) Connections(ctx context.Context, p identity.Principal) ([]ExternalConnection, error) {
	rows, e := s.DB.QueryContext(ctx, `SELECT connection_id,version,name,endpoint,auth_mode,state,enabled,catalogue,catalogue_digest,selected_tools FROM assistant_external_connections WHERE user_id=? AND class_id=? AND state<>'deleted' AND `+active+` ORDER BY name,connection_id LIMIT 16`, scope(p)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []ExternalConnection{}
	for rows.Next() {
		var v ExternalConnection
		var tools, selected []byte
		if e = rows.Scan(&v.ID, &v.Version, &v.Name, &v.Endpoint, &v.AuthMode, &v.State, &v.Enabled, &tools, &v.Digest, &selected); e != nil {
			return nil, e
		}
		if json.Unmarshal(tools, &v.Tools) != nil || json.Unmarshal(selected, &v.Selected) != nil {
			return nil, identity.ErrUnavailable
		}
		out = append(out, v)
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	if _, e = s.Profile(ctx, p); e != nil {
		return nil, e
	}
	return out, nil
}
func (s Store) Connection(ctx context.Context, p identity.Principal, id string, vault *externalmcp.Vault) (ExternalConnection, externalmcp.Credential, error) {
	var c externalmcp.Credential
	var v ExternalConnection
	if !skillID.MatchString(id) {
		return v, c, identity.ErrInvalid
	}
	var raw, tools, selected []byte
	e := s.DB.QueryRowContext(ctx, `SELECT connection_id,version,name,endpoint,auth_mode,state,enabled,catalogue,catalogue_digest,selected_tools,credential FROM assistant_external_connections WHERE user_id=? AND class_id=? AND connection_id=? AND state<>'deleted' AND `+active, append([]any{p.UserID, p.ClassID, id}, scope(p)[2:]...)...).Scan(&v.ID, &v.Version, &v.Name, &v.Endpoint, &v.AuthMode, &v.State, &v.Enabled, &tools, &v.Digest, &selected, &raw)
	if e != nil {
		return v, c, readError(e)
	}
	if json.Unmarshal(tools, &v.Tools) != nil || json.Unmarshal(selected, &v.Selected) != nil {
		return v, c, identity.ErrUnavailable
	}
	c, e = vault.Open(raw, connectionScope(p, id))
	if e != nil {
		return v, externalmcp.Credential{}, identity.ErrUnavailable
	}
	return v, c, nil
}
func (s Store) SaveConnection(ctx context.Context, p identity.Principal, in ExternalConnectionInput, vault *externalmcp.Vault) (ExternalConnection, error) {
	var out ExternalConnection
	if !skillID.MatchString(in.ID) || in.Version < 0 || strings.TrimSpace(in.Name) == "" || utf8.RuneCountInString(in.Name) > 60 {
		return out, identity.ErrInvalid
	}
	if _, e := externalmcp.ParseURL(in.Endpoint); e != nil {
		return out, identity.ErrInvalid
	}
	credential := in.Credential
	if credential == nil {
		if in.Version == 0 {
			return out, identity.ErrInvalid
		}
		old, c, e := s.Connection(ctx, p, in.ID, vault)
		if e != nil {
			return out, e
		}
		if old.Version != in.Version {
			return out, identity.ErrConflict
		}
		if old.Endpoint != in.Endpoint {
			return out, identity.ErrInvalid
		}
		credential = &c
	}
	encrypted, e := vault.Seal(*credential, connectionScope(p, in.ID))
	if e != nil {
		return out, identity.ErrInvalid
	}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	var result sql.Result
	if in.Version == 0 {
		var count int
		e = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM assistant_external_connections WHERE user_id=? AND class_id=? AND state<>'deleted' FOR UPDATE`, p.UserID, p.ClassID).Scan(&count)
		if e != nil {
			return out, e
		}
		if count >= 16 {
			return out, identity.ErrInvalid
		}
		result, e = tx.ExecContext(ctx, `INSERT INTO assistant_external_connections(user_id,class_id,connection_id,version,name,endpoint,credential,auth_mode,state,enabled,catalogue,catalogue_digest,selected_tools) SELECT ?,?,?,1,?,?,?,?,'untested',FALSE,JSON_ARRAY(),'',JSON_ARRAY() WHERE `+active, append([]any{p.UserID, p.ClassID, in.ID, in.Name, in.Endpoint, encrypted, credential.Mode}, scope(p)[2:]...)...)
	} else {
		result, e = tx.ExecContext(ctx, `UPDATE assistant_external_connections SET name=?,endpoint=?,credential=?,auth_mode=?,version=version+1,state='untested',enabled=FALSE,catalogue=JSON_ARRAY(),catalogue_digest='',selected_tools=JSON_ARRAY() WHERE user_id=? AND class_id=? AND connection_id=? AND version=? AND state<>'deleted' AND `+active, append([]any{in.Name, in.Endpoint, encrypted, credential.Mode, p.UserID, p.ClassID, in.ID, in.Version}, scope(p)[2:]...)...)
	}
	if e != nil {
		return out, e
	}
	n, e := result.RowsAffected()
	if e != nil {
		return out, e
	}
	if n != 1 {
		return out, identity.ErrConflict
	}
	if e = tx.Commit(); e != nil {
		return out, e
	}
	out, _, e = s.Connection(ctx, p, in.ID, vault)
	return out, e
}
func ConnectionState(e error) string {
	switch {
	case e == nil:
		return "ready"
	case errors.Is(e, externalmcp.ErrAuth):
		return "auth_failed"
	case errors.Is(e, externalmcp.ErrProtocol) || errors.Is(e, externalmcp.ErrAddress):
		return "unsupported"
	default:
		return "unavailable"
	}
}
func (s Store) ConnectionTestResult(ctx context.Context, p identity.Principal, old ExternalConnection, tools []externalmcp.Tool, digest string, testError error) error {
	state := ConnectionState(testError)
	if testError != nil {
		tools = []externalmcp.Tool{}
		digest = ""
	}
	if state == "ready" && old.Digest != "" && old.Digest != digest {
		state = "catalogue_changed"
	}
	raw, _ := json.Marshal(tools)
	result, e := s.DB.ExecContext(ctx, `UPDATE assistant_external_connections SET version=version+1,state=?,enabled=FALSE,catalogue=?,catalogue_digest=?,selected_tools=JSON_ARRAY() WHERE user_id=? AND class_id=? AND connection_id=? AND version=? AND state<>'deleted' AND `+active, append([]any{state, string(raw), digest, p.UserID, p.ClassID, old.ID, old.Version}, scope(p)[2:]...)...)
	if e != nil {
		return e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		return identity.ErrConflict
	}
	return e
}
func (s Store) SelectConnectionTools(ctx context.Context, p identity.Principal, old ExternalConnection, selected []string, enabled, remove bool) error {
	if selected == nil || len(selected) > 16 {
		return identity.ErrInvalid
	}
	seen := map[string]bool{}
	for _, name := range selected {
		found := false
		for _, t := range old.Tools {
			if t.Name == name {
				found = true
			}
		}
		if !found || seen[name] {
			return identity.ErrInvalid
		}
		seen[name] = true
	}
	if enabled && (len(selected) == 0 || old.State != "ready" && old.State != "catalogue_changed") {
		return identity.ErrConflict
	}
	state := old.State
	if enabled {
		state = "ready"
	}
	if remove {
		state = "deleted"
		enabled = false
		selected = []string{}
	}
	raw, _ := json.Marshal(selected)
	result, e := s.DB.ExecContext(ctx, `UPDATE assistant_external_connections SET version=version+1,state=?,enabled=?,selected_tools=?,credential=IF(?,'',credential) WHERE user_id=? AND class_id=? AND connection_id=? AND version=? AND state<>'deleted' AND `+active, append([]any{state, enabled, string(raw), remove, p.UserID, p.ClassID, old.ID, old.Version}, scope(p)[2:]...)...)
	if e != nil {
		return e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		return identity.ErrConflict
	}
	return e
}
func ExternalArgumentsDigest(name string, args map[string]any) string {
	b, _ := json.Marshal(map[string]any{"tool": name, "arguments": args})
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
