//go:build ocrmigration

package migrations

import (
	"context"
	"regexp"
	"strings"
)

// DownEmptyImagesForTest is absent from production binaries. Every Document
// and OCR table must be empty, the explicit test database must match, and the
// metadata deliberately stays dirty8. Real rollback restores a separate backup.
func (e Executor) DownEmptyImagesForTest(ctx context.Context, confirmed string) error {
	if confirmed != e.Database || !regexp.MustCompile(`^ocr_image_migration_[a-z0-9_]+$`).MatchString(confirmed) {
		return ErrState
	}
	c, err := e.lock(ctx)
	if err != nil {
		return err
	}
	defer unlock(c)
	if e.Check(ctx, 8) != nil {
		return ErrState
	}
	for _, table := range append(append([]string{}, documentTables...), ocrTables...) {
		var count int
		if e.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM `"+table+"`").Scan(&count) != nil || count != 0 {
			return ErrState
		}
	}
	if _, err = e.DB.ExecContext(ctx, "UPDATE schema_migrations SET dirty=1 WHERE version=8"); err != nil {
		return ErrState
	}
	raw, err := files.ReadFile("sql/000008_image_originals.down.sql")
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
	return nil
}
