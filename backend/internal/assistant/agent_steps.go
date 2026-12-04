package assistant

import (
	"context"
	"encoding/json"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type AgentStep struct {
	Number   int    `json:"number"`
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	State    string `json:"state"`
	Summary  string `json:"summary"`
	Duration int64  `json:"duration_ms"`
}

// The insert is the durable dispatch boundary. A repeated step never dispatches again.
func (s Store) StartStep(ctx context.Context, p identity.Principal, turn Turn, step AgentStep) error {
	if step.Number < 1 || step.Number > 20 || len([]rune(step.Name)) > 120 {
		return identity.ErrInvalid
	}
	result, e := s.DB.ExecContext(ctx, `INSERT INTO assistant_agent_steps(turn_id,step_number,kind,name,state,summary) SELECT t.id,?,?,?,'running','' FROM assistant_turns t JOIN assistant_conversations c ON c.id=t.conversation_id WHERE t.id=? AND t.status='generating' AND t.deadline_at>UTC_TIMESTAMP(3) AND `+owned, append([]any{step.Number, step.Kind, step.Name, turn.ID}, access(p, turn.ConversationID)...)...)
	if e != nil {
		return e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		return identity.ErrConflict
	}
	return e
}

// Finalization may run after cancellation. It updates only a previously admitted step.
func (s Store) FinishStep(ctx context.Context, turnID string, number int, state, summary string, elapsed time.Duration) error {
	if len([]rune(summary)) > 1200 {
		summary = string([]rune(summary)[:1200])
	}
	_, e := s.DB.ExecContext(ctx, `UPDATE assistant_agent_steps SET state=?,summary=?,duration_ms=? WHERE turn_id=? AND step_number=? AND state='running'`, state, summary, max(int64(0), elapsed.Milliseconds()), turnID, number)
	return e
}
func (s Store) Steps(ctx context.Context, p identity.Principal, conversation, turn string) ([]AgentStep, error) {
	if _, e := s.Get(ctx, p, conversation, turn); e != nil {
		return nil, e
	}
	rows, e := s.DB.QueryContext(ctx, `SELECT st.step_number,st.kind,st.name,CASE WHEN st.state='running' AND (t.status<>'generating' OR t.deadline_at<=UTC_TIMESTAMP(3)) THEN 'interrupted' ELSE st.state END,st.summary,st.duration_ms FROM assistant_agent_steps st JOIN assistant_turns t ON t.id=st.turn_id JOIN assistant_conversations c ON c.id=t.conversation_id WHERE t.id=? AND `+owned+` ORDER BY st.step_number`, append([]any{turn}, access(p, conversation)...)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []AgentStep{}
	for rows.Next() {
		var v AgentStep
		if e = rows.Scan(&v.Number, &v.Kind, &v.Name, &v.State, &v.Summary, &v.Duration); e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

type ExternalConsent struct {
	ConnectionID string         `json:"connection_id"`
	Version      int            `json:"version"`
	Catalogue    string         `json:"catalogue"`
	Digest       string         `json:"digest"`
	Tool         string         `json:"tool"`
	Arguments    map[string]any `json:"arguments"`
	Approved     bool           `json:"approved"`
	Name         string         `json:"name"`
	Endpoint     string         `json:"endpoint"`
}

func (s Store) RequireConsent(ctx context.Context, p identity.Principal, conversation string, c ExternalConnection, tool string, args map[string]any) (bool, error) {
	digest := ExternalArgumentsDigest(tool, args)
	raw, e := json.Marshal(args)
	if e != nil || len(raw) > 8192 {
		return false, identity.ErrInvalid
	}
	_, e = s.DB.ExecContext(ctx, `INSERT INTO assistant_external_consents(conversation_id,connection_id,connection_version,catalogue_digest,argument_digest,tool_name,arguments) SELECT c.id,?,?,?,?,?,? FROM assistant_conversations c JOIN assistant_external_connections ec ON ec.user_id=c.user_id AND ec.class_id=c.class_id WHERE ec.connection_id=? AND ec.version=? AND ec.enabled AND ec.state='ready' AND `+owned+` ON DUPLICATE KEY UPDATE argument_digest=assistant_external_consents.argument_digest`, append([]any{c.ID, c.Version, c.Digest, digest, tool, string(raw), c.ID, c.Version}, access(p, conversation)...)...)
	if e != nil {
		return false, e
	}
	var approved bool
	e = s.DB.QueryRowContext(ctx, `SELECT co.approved FROM assistant_external_consents co JOIN assistant_conversations c ON c.id=co.conversation_id WHERE co.connection_id=? AND co.connection_version=? AND co.argument_digest=? AND `+owned, append([]any{c.ID, c.Version, digest}, access(p, conversation)...)...).Scan(&approved)
	return approved, readError(e)
}
func (s Store) Consents(ctx context.Context, p identity.Principal, conversation string) ([]ExternalConsent, error) {
	if e := s.Owns(ctx, p, conversation); e != nil {
		return nil, e
	}
	rows, e := s.DB.QueryContext(ctx, `SELECT co.connection_id,co.connection_version,co.catalogue_digest,co.argument_digest,co.tool_name,co.arguments,co.approved,ec.name,ec.endpoint FROM assistant_external_consents co JOIN assistant_conversations c ON c.id=co.conversation_id JOIN assistant_external_connections ec ON ec.user_id=c.user_id AND ec.class_id=c.class_id AND ec.connection_id=co.connection_id AND ec.version=co.connection_version AND ec.catalogue_digest=co.catalogue_digest WHERE ec.enabled AND ec.state='ready' AND NOT co.approved AND `+owned+` ORDER BY co.connection_id,co.argument_digest LIMIT 32`, access(p, conversation)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []ExternalConsent{}
	for rows.Next() {
		var v ExternalConsent
		var raw []byte
		if e = rows.Scan(&v.ConnectionID, &v.Version, &v.Catalogue, &v.Digest, &v.Tool, &raw, &v.Approved, &v.Name, &v.Endpoint); e != nil {
			return nil, e
		}
		if e = json.Unmarshal(raw, &v.Arguments); e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) ApproveConsent(ctx context.Context, p identity.Principal, conversation string, in ExternalConsent) error {
	if !skillID.MatchString(in.ConnectionID) || in.Version < 1 || len(in.Digest) != 64 {
		return identity.ErrInvalid
	}
	result, e := s.DB.ExecContext(ctx, `UPDATE assistant_external_consents co JOIN assistant_conversations c ON c.id=co.conversation_id JOIN assistant_external_connections ec ON ec.user_id=c.user_id AND ec.class_id=c.class_id AND ec.connection_id=co.connection_id AND ec.version=co.connection_version AND ec.catalogue_digest=co.catalogue_digest SET co.approved=? WHERE co.connection_id=? AND co.connection_version=? AND co.argument_digest=? AND ec.enabled AND ec.state='ready' AND `+owned, append([]any{in.Approved, in.ConnectionID, in.Version, in.Digest}, access(p, conversation)...)...)
	if e != nil {
		return e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		return identity.ErrConflict
	}
	return e
}
