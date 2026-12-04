package mysqlstore

import (
	"context"
	"database/sql"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

// ReuseSemanticBuild only accelerates a fully reusable generation. It retains
// the existing five-second transaction, class epoch lock and complete source,
// owner/lease/profile/artifact checks. Partial sets perform no writes and use
// the original per-source path. CompleteSemanticBuild still rechecks the entire
// current source and candidate set in its own transaction before publishing.
func (s *Store) ReuseSemanticBuild(ctx context.Context, w semantic.BuildWork) (bool, error) {
	reused := false
	err := s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, err := freshBuildSources(ctx, tx, w)
		if err != nil {
			return err
		}
		if len(snapshot.Sources) == 0 {
			return nil
		}
		for _, source := range snapshot.Sources {
			valid, err := reusableSemanticArtifact(ctx, tx, w.ClassID, source)
			if err != nil {
				return err
			}
			if !valid {
				return nil
			}
		}
		// Nothing is attached until every receipt-bound source and raw vector passed.
		placeholders := make([]string, len(snapshot.Sources))
		args := make([]any, 0, 5*len(snapshot.Sources))
		for i, source := range snapshot.Sources {
			placeholders[i] = "(?,?,?,?,?)"
			args = append(args, semanticHex(w.Version, 32), w.ClassID, semanticHex(semantic.ProfileID, 32), semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32))
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO semantic_generation_items VALUES"+strings.Join(placeholders, ",")+" ON DUPLICATE KEY UPDATE source_key=source_key", args...); err != nil {
			return documentError(ctx, err)
		}
		if _, err = tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET processed=(SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=?),updated_at=UTC_TIMESTAMP(3) WHERE id=?", semanticHex(w.Version, 32), w.JobID); err != nil {
			return documentError(ctx, err)
		}
		if err = s.semanticHook("build-reuse"); err != nil {
			return err
		}
		reused = true
		return nil
	})
	return reused && err == nil, err
}
