package mysqlstore

import (
	"context"
	_ "embed"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"strings"
	"time"
)

//go:embed session_policies.sql
var sessionPoliciesDDL string

func (s *Store) SessionPoliciesInstalled(ctx context.Context) (bool, error) {
	var n int
	e := s.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='session_policies'").Scan(&n)
	return n == 1, e
}

func (s *Store) InstallSessionPolicies(ctx context.Context) error {
	if _, e := s.DB.ExecContext(ctx, sessionPoliciesDDL); e != nil {
		return e
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	// INSERT IGNORE fixes the first migration deadline; a restart can never move
	// it forward. Legacy first-login/rotation times were not retained, so stay NULL.
	if _, e = tx.ExecContext(ctx, `INSERT IGNORE INTO session_policies(session_id,mode,created_at,last_rotated_at,absolute_expires_at,device)
 SELECT id,'legacy',NULL,NULL,LEAST(refresh_expires,UTC_TIMESTAMP(3)+INTERVAL 7 DAY),'升级前会话（设备未知）' FROM sessions`); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, `UPDATE sessions s JOIN session_policies p ON p.session_id=s.id SET s.refresh_expires=LEAST(s.refresh_expires,p.absolute_expires_at)`); e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Store) CheckSessionPolicies(ctx context.Context) error {
	var n int
	e := s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM sessions s LEFT JOIN session_policies p ON p.session_id=s.id WHERE p.session_id IS NULL OR s.refresh_expires>p.absolute_expires_at`).Scan(&n)
	if e != nil {
		return e
	}
	if n != 0 {
		return identity.ErrUnavailable
	}
	return nil
}
func (t *transaction) loadPolicy(se *identity.Session) error {
	if !t.policies {
		return nil
	}
	var p identity.SessionPolicy
	e := t.tx.QueryRowContext(t.ctx, `SELECT mode,created_at,last_rotated_at,absolute_expires_at,device FROM session_policies WHERE session_id=?`, se.ID).Scan(&p.Mode, &p.Created, &p.Rotated, &p.Absolute, &p.Device)
	if e != nil {
		return identity.ErrUnavailable
	}
	se.Policy = &p
	return nil
}
func (t *transaction) SavePolicy(id string, p identity.SessionPolicy) error {
	if !t.policies {
		return identity.ErrUnavailable
	}
	_, e := t.tx.ExecContext(t.ctx, `INSERT INTO session_policies(session_id,mode,created_at,last_rotated_at,absolute_expires_at,device) VALUES(?,?,?,?,?,?)
 ON DUPLICATE KEY UPDATE last_rotated_at=?`, id, p.Mode, p.Created, p.Rotated, p.Absolute, p.Device, p.Rotated)
	return translated(e)
}
func policyStamp(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.UTC().Format(time.RFC3339Nano)
	return &s
}
func (t *transaction) SessionViews(uid, current string, now time.Time, page int) (out []identity.SessionView, total int, err error) {
	out = []identity.SessionView{}
	if !t.policies {
		return out, 0, identity.ErrUnavailable
	}
	filter := ` FROM sessions s JOIN session_policies p ON p.session_id=s.id JOIN users u ON u.id=s.user_id
 WHERE s.user_id=? AND NOT s.revoked AND s.security_version=u.security_version AND s.refresh_expires>? AND p.absolute_expires_at>?`
	if e := t.tx.QueryRowContext(t.ctx, "SELECT COUNT(*)"+filter, uid, now, now).Scan(&total); e != nil {
		return out, 0, translated(e)
	}
	rows, e := t.tx.QueryContext(t.ctx, `SELECT s.id,p.mode,p.device,p.created_at,p.last_rotated_at,s.refresh_expires,p.absolute_expires_at
 FROM sessions s JOIN session_policies p ON p.session_id=s.id JOIN users u ON u.id=s.user_id
 WHERE s.user_id=? AND NOT s.revoked AND s.security_version=u.security_version AND s.refresh_expires>? AND p.absolute_expires_at>?
 ORDER BY s.id=? DESC,COALESCE(p.last_rotated_at,p.created_at) DESC,s.id LIMIT ? OFFSET ?`, uid, now, now, current, identity.SessionPageSize, (page-1)*identity.SessionPageSize)
	if e != nil {
		return out, 0, translated(e)
	}
	defer rows.Close()
	for rows.Next() {
		var v identity.SessionView
		var created, rotated *time.Time
		var idle, absolute time.Time
		if e = rows.Scan(&v.ID, &v.Mode, &v.Device, &created, &rotated, &idle, &absolute); e != nil {
			return nil, 0, translated(e)
		}
		v.Current = v.ID == current
		v.Created = policyStamp(created)
		v.Rotated = policyStamp(rotated)
		v.Idle = idle.UTC().Format(time.RFC3339Nano)
		v.Absolute = absolute.UTC().Format(time.RFC3339Nano)
		out = append(out, v)
	}
	return out, total, translated(rows.Err())
}
func (t *transaction) RevokeOthers(uid, current string) error {
	if !t.policies || len(current) != 32 || strings.TrimSpace(uid) == "" {
		return identity.ErrUnavailable
	}
	_, e := t.tx.ExecContext(t.ctx, "UPDATE sessions SET revoked=TRUE WHERE user_id=? AND id<>? AND NOT revoked", uid, current)
	return translated(e)
}

var _ identity.PolicyTx = (*transaction)(nil)
