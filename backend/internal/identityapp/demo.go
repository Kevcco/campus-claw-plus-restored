package identityapp

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"

	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func readDemoAccounts(ctx context.Context, db *sql.DB, origin, path string) ([]httpserver.DemoAccount, error) {
	fail := errors.New("local demo configuration invalid")
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || (u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" && u.Hostname() != "::1") || !filepath.IsAbs(path) {
		return nil, fail
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, fail
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 8192 {
		return nil, fail
	}
	raw, err := io.ReadAll(io.LimitReader(f, 8193))
	if err != nil {
		return nil, fail
	}
	accounts, err := parseDemoAccounts(raw)
	if err != nil {
		return nil, fail
	}
	for _, a := range accounts {
		var actualRole, classID string
		var enabled bool
		err = db.QueryRowContext(ctx, `SELECT u.role,u.enabled,MIN(c.id) FROM users u JOIN class_memberships m ON m.user_id=u.id AND m.active JOIN classes c ON c.id=m.class_id AND c.active WHERE u.username=? GROUP BY u.id,u.role,u.enabled`, a.Username).Scan(&actualRole, &enabled, &classID)
		if err != nil || !enabled || actualRole != a.Role || classID != a.ClassID {
			return nil, fail
		}
	}
	return accounts, nil
}

func parseDemoAccounts(raw []byte) ([]httpserver.DemoAccount, error) {
	fail := errors.New("local demo configuration invalid")
	var accounts []httpserver.DemoAccount
	if strictjson.Decode(raw, &accounts) != nil || len(accounts) != 4 {
		return nil, fail
	}
	seen := map[string]bool{}
	for i, a := range accounts {
		role := "student"
		if i >= 2 {
			role = "teacher"
		}
		if a.Alias != httpserver.DemoAliases[i] || a.Role != role || !materials.ValidID(a.ClassID) || !identity.TextLength(a.Username, 1, 64) || !identity.TextLength(a.Password, 12, 128) || seen[a.Username] {
			return nil, fail
		}
		seen[a.Username] = true
	}
	if accounts[0].ClassID != accounts[2].ClassID || accounts[1].ClassID != accounts[3].ClassID || accounts[0].ClassID == accounts[1].ClassID {
		return nil, fail
	}
	return accounts, nil
}
