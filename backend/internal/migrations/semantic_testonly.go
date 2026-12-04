//go:build semanticmigration

package migrations

import (
	"context"
	"regexp"
	"strings"
)

// DownEmptySemanticForTest never exists in production binaries. Only empty
// new tables in an explicitly named disposable integration DB may be removed.
// Metadata remains dirty9: this cannot masquerade as a rollback to clean8.
func (e Executor) DownEmptySemanticForTest(ctx context.Context, confirmed string) error {
	if confirmed != e.Database || !regexp.MustCompile(`^semantic_migration_[a-z0-9_]+$`).MatchString(confirmed) {
		return ErrState
	}
	c, err := e.lock(ctx)
	if err != nil {
		return err
	}
	defer unlock(c)
	if e.Check(ctx, 9) != nil {
		return ErrState
	}
	for _, table := range semanticTables {
		var count int
		if e.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM `"+table+"`").Scan(&count) != nil || count != 0 {
			return ErrState
		}
	}
	if _, err = e.DB.ExecContext(ctx, "UPDATE schema_migrations SET dirty=1 WHERE version=9"); err != nil {
		return ErrState
	}
	raw, err := files.ReadFile("sql/000009_semantic_index.down.sql")
	if err != nil {
		return ErrState
	}
	for _, statement := range strings.Split(string(raw), ";") {
		if strings.TrimSpace(statement) != "" {
			if _, err = e.DB.ExecContext(ctx, statement); err != nil {
				return ErrState
			}
		}
	}
	return e.Structure(ctx, 8)
}
