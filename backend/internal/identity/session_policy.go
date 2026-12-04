package identity

import (
	"context"
	"strings"
	"time"
)

// Policy belongs to the locked session. Neither a request's User-Agent nor its
// remember option can replace the authenticated identity or extend this limit.
type SessionPolicy struct {
	Mode             string
	Created, Rotated *time.Time
	Absolute         time.Time
	Device           string
}
type SessionView struct {
	ID       string  `json:"id"`
	Current  bool    `json:"current"`
	Mode     string  `json:"mode"`
	Device   string  `json:"device"`
	Created  *string `json:"created_at"`
	Rotated  *string `json:"last_rotated_at"`
	Idle     string  `json:"idle_expires_at"`
	Absolute string  `json:"absolute_expires_at"`
}
type SessionList struct {
	Items    []SessionView `json:"items"`
	AsOf     string        `json:"as_of"`
	Current  SessionView   `json:"current"`
	Page     int           `json:"page"`
	PageSize int           `json:"page_size"`
	Total    int           `json:"total"`
}

const SessionPageSize = 20

type PolicyTx interface {
	SavePolicy(string, SessionPolicy) error
	SessionViews(string, string, time.Time, int) ([]SessionView, int, error)
	RevokeOthers(string, string) error
}

func (s *Service) EnableSessionPolicies()       { s.policies = true }
func (s *Service) SessionPoliciesEnabled() bool { return s.policies }
func DeviceDescription(agent string) string {
	// Only coarse, known names are persisted, never a raw or attacker supplied UA.
	if len(agent) > 1024 {
		return "其他浏览器"
	}
	browser := "其他浏览器"
	switch {
	case strings.Contains(agent, "Edg/"):
		browser = "Edge"
	case strings.Contains(agent, "Firefox/"):
		browser = "Firefox"
	case strings.Contains(agent, "Chrome/"):
		browser = "Chrome"
	case strings.Contains(agent, "Safari/"):
		browser = "Safari"
	}
	os := ""
	switch {
	case strings.Contains(agent, "Android"):
		os = "Android"
	case strings.Contains(agent, "iPhone") || strings.Contains(agent, "iPad"):
		os = "iOS"
	case strings.Contains(agent, "Windows"):
		os = "Windows"
	case strings.Contains(agent, "Macintosh"):
		os = "macOS"
	case strings.Contains(agent, "Linux"):
		os = "Linux"
	}
	if os != "" {
		return browser + " · " + os
	}
	return browser
}
func (s *Service) LoginWithOptions(ctx context.Context, username, password, rid string, remember bool, agent string) (Issued, error) {
	if !s.policies {
		return Issued{}, ErrUnavailable
	}
	return s.login(ctx, username, password, rid, remember, DeviceDescription(agent))
}
func (s *Service) Sessions(ctx context.Context, access string, pages ...int) (out SessionList, err error) {
	out.Items = []SessionView{}
	out.Page, out.PageSize = 1, SessionPageSize
	if len(pages) > 1 {
		return out, ErrInvalid
	}
	if len(pages) == 1 {
		out.Page = pages[0]
	}
	if out.Page < 1 || out.Page > 10000 {
		return out, ErrInvalid
	}
	if !s.policies {
		return out, ErrUnavailable
	}
	err = s.transaction(ctx, func(tx Tx) error {
		u, se, _, e := s.access(tx, access)
		if e != nil {
			return e
		}
		p, ok := tx.(PolicyTx)
		if !ok {
			return ErrUnavailable
		}
		now := s.now().UTC().Truncate(time.Millisecond)
		out.AsOf = now.Format(time.RFC3339Nano)
		stamp := func(t *time.Time) *string {
			if t == nil {
				return nil
			}
			v := t.UTC().Format(time.RFC3339Nano)
			return &v
		}
		out.Current = SessionView{ID: se.ID, Current: true, Mode: se.Policy.Mode, Device: se.Policy.Device, Created: stamp(se.Policy.Created), Rotated: stamp(se.Policy.Rotated), Idle: se.RefreshExpires.UTC().Format(time.RFC3339Nano), Absolute: se.Policy.Absolute.UTC().Format(time.RFC3339Nano)}
		out.Items, out.Total, e = p.SessionViews(u.ID, se.ID, now, out.Page)
		return e
	})
	return
}

// Used only by the transport to share the existing password-attempt limiter.
// This value is never part of a public response or audit record.
func (s *Service) PasswordSubject(ctx context.Context, access string) (name string, err error) {
	err = s.transaction(ctx, func(tx Tx) error {
		u, _, _, e := s.access(tx, access)
		if e == nil {
			name = u.Username
		}
		return e
	})
	return
}

func (s *Service) rotatePolicy(tx Tx, se *Session, create bool, now time.Time) (*int, error) {
	if !s.policies {
		return nil, nil
	}
	p, ok := tx.(PolicyTx)
	if !ok || se.Policy == nil || !now.Before(se.Policy.Absolute) {
		return nil, ErrUnauthenticated
	}
	if se.Policy.Mode != "session" && se.Policy.Mode != "remember" && se.Policy.Mode != "legacy" {
		return nil, ErrUnavailable
	}
	if se.RefreshExpires.After(se.Policy.Absolute) {
		se.RefreshExpires = se.Policy.Absolute
	}
	se.Policy.Rotated = &now
	age := 0
	if se.Policy.Mode != "session" {
		age = int(se.RefreshExpires.Sub(now) / time.Second)
		if age < 1 {
			return nil, ErrUnauthenticated
		}
	}
	// The session row already exists; caller inserts it before this write.
	if err := p.SavePolicy(se.ID, *se.Policy); err != nil {
		return nil, err
	}
	return &age, nil
}
