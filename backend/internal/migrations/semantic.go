package migrations

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// DI-SC-15/22..25: available prepared9, never an automatic schema upgrade.
var semanticTables = []string{"semantic_profiles", "semantic_source_epochs", "semantic_generations", "semantic_index_heads", "semantic_index_jobs", "semantic_embedding_attempts", "semantic_vector_artifacts", "semantic_generation_items", "semantic_rebuild_keys", "semantic_query_quota"}

const semanticStructureSHA = "45cb8a990245d1d7e0742af355c919c9aea18113cb92a09da26721e8fb2254a0"

func semanticDefinitions() (map[string]string, error) {
	raw, err := files.ReadFile("semantic-structure.json")
	if err != nil {
		return nil, ErrState
	}
	digest := sha256.Sum256(raw)
	var snapshot struct {
		Tables map[string]string `json:"tables"`
	}
	if hex.EncodeToString(digest[:]) != semanticStructureSHA || json.Unmarshal(raw, &snapshot) != nil || len(snapshot.Tables) != 11 || snapshot.Tables["document_chunks"] == "" {
		return nil, ErrState
	}
	for _, name := range semanticTables {
		if snapshot.Tables[name] == "" {
			return nil, ErrState
		}
	}
	return snapshot.Tables, nil
}

// A valid prefix is exactly the old eight schemas, optionally followed by
// the atomic source-key ALTER and an uninterrupted prefix of ten CREATEs.
// No DDL or metadata writes happen until this complete preflight succeeds.
func (e Executor) semanticPrefix(ctx context.Context) (int, error) {
	expected, err := semanticDefinitions()
	if err != nil {
		return 0, err
	}
	changed := e.documentStructure(ctx, "document_chunks", 9) == nil
	if err = e.structureBase(ctx, 8, false, changed); err != nil {
		return 0, err
	}
	rows, err := e.DB.QueryContext(ctx, "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND LEFT(TABLE_NAME,9)='semantic_'", e.Database)
	if err != nil {
		return 0, ErrState
	}
	present := map[string]bool{}
	for rows.Next() {
		var name string
		if rows.Scan(&name) != nil || expected[name] == "" {
			rows.Close()
			return 0, ErrState
		}
		present[name] = true
	}
	err = rows.Err()
	rows.Close()
	if err != nil || (!changed && len(present) != 0) {
		return 0, ErrState
	}
	prefix := 0
	if changed {
		prefix = 1
	}
	missing := false
	for _, table := range semanticTables {
		if !present[table] {
			missing = true
			continue
		}
		if missing {
			return 0, ErrState
		}
		var name, actual, engine, format string
		if e.DB.QueryRowContext(ctx, "SELECT ENGINE,ROW_FORMAT FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?", e.Database, table).Scan(&engine, &format) != nil || engine != "InnoDB" || format != "Dynamic" {
			return 0, ErrState
		}
		if e.DB.QueryRowContext(ctx, "SHOW CREATE TABLE `"+table+"`").Scan(&name, &actual) != nil || name != table || canonicalDocumentDefinition(actual) != canonicalDocumentDefinition(expected[table]) {
			return 0, ErrState
		}
		prefix++
	}
	return prefix, nil
}

func (e Executor) completeSemanticDDL(ctx context.Context) error {
	raw, err := files.ReadFile("sql/000009_semantic_index.up.sql")
	if err != nil {
		return ErrState
	}
	var statements []string
	for _, s := range strings.Split(string(raw), ";") {
		if strings.TrimSpace(s) != "" {
			statements = append(statements, s)
		}
	}
	if len(statements) != 11 {
		return ErrState
	}
	for {
		prefix, err := e.semanticPrefix(ctx)
		if err != nil {
			return err
		}
		if prefix == len(statements) {
			return nil
		}
		stepCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		_, err = e.DB.ExecContext(stepCtx, statements[prefix])
		cancel()
		if err != nil {
			return fmt.Errorf("migration 000009 step %d failed", prefix+1)
		}
		// Recheck the exact committed state before another step or dirty clear.
		after, err := e.semanticPrefix(ctx)
		if err != nil || after != prefix+1 {
			return ErrState
		}
		if e.AfterDDL != nil {
			if err = e.AfterDDL(9, prefix+1); err != nil {
				return fmt.Errorf("migration 000009 step %d interrupted", prefix+1)
			}
		}
	}
}
