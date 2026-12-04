package migrations

import "context"

// AT-SC-20: composite ownership/receipt FKs and exact binary key semantics are
// checked before repair can clear dirty metadata. No cascaded deletes.
var assignmentTables = map[string][]string{
	"assignments":            {"fk_assignment_class:1:class_id:classes:id", "fk_assignment_teacher:1:teacher_id:users:id"},
	"submissions":            {"fk_submission_assignment:1:assignment_id:assignments:id", "fk_submission_assignment:2:class_id:assignments:class_id", "fk_submission_assignment:3:assignment_version:assignments:version", "fk_submission_student:1:student_id:users:id"},
	"tasks":                  {"fk_task_submission:1:submission_id:submissions:id"},
	"task_outbox":            {"fk_outbox_task:1:task_id:tasks:id"},
	"submission_idempotency": {"fk_submission_replay:1:submission_id:submissions:id", "fk_submission_replay:2:assignment_id:submissions:assignment_id", "fk_submission_replay:3:class_id:submissions:class_id", "fk_submission_replay:4:user_id:submissions:student_id", "fk_task_replay:1:task_id:tasks:id", "fk_task_replay:2:submission_id:tasks:submission_id"},
}

var materialForeignKeyGroups = map[string][]string{
	"material_idempotency": {"fk_replay_material:1:material_id:materials:id", "fk_replay_material:2:class_id:materials:class_id", "fk_replay_material:3:material_version:materials:version"},
	"material_chunks":      {"fk_chunk_material:1:material_id:materials:id", "fk_chunk_material:2:class_id:materials:class_id", "fk_chunk_material:3:material_version:materials:version"},
}

// Keep the legacy guards against cascades, split composite keys,
// cross-database assignment references and noncanonical assignment indexes.
func (e Executor) checkBusinessStructure(ctx context.Context, tables []string, engines map[string][]string) error {
	invalidRules, err := e.tableValues(ctx, tables, `SELECT TABLE_NAME, CONSTRAINT_NAME
		FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=? AND TABLE_NAME IN (%s)
		AND TABLE_NAME IN ('materials','material_idempotency','material_chunks','assignments','submissions','tasks','task_outbox','submission_idempotency')
		AND (DELETE_RULE NOT IN ('NO ACTION','RESTRICT') OR UPDATE_RULE NOT IN ('NO ACTION','RESTRICT'))`)
	if err != nil || len(invalidRules) != 0 {
		return ErrState
	}
	invalidIndexes, err := e.tableValues(ctx, tables, `SELECT TABLE_NAME, INDEX_NAME
		FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (%s)
		AND TABLE_NAME IN ('assignments','submissions','tasks','task_outbox','submission_idempotency')
		AND (SUB_PART IS NOT NULL OR INDEX_TYPE<>'BTREE' OR IS_VISIBLE<>'YES' OR EXPRESSION IS NOT NULL OR COLLATION<>'A')`)
	if err != nil || len(invalidIndexes) != 0 {
		return ErrState
	}
	groupedKeys, err := e.tableValues(ctx, tables, `SELECT TABLE_NAME,
		CASE WHEN TABLE_NAME IN ('assignments','submissions','tasks','task_outbox','submission_idempotency') AND REFERENCED_TABLE_SCHEMA<>TABLE_SCHEMA THEN 'foreign_schema'
		ELSE CONCAT(CONSTRAINT_NAME,':',ORDINAL_POSITION,':',COLUMN_NAME,':',REFERENCED_TABLE_NAME,':',REFERENCED_COLUMN_NAME) END
		FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (%s)
		AND ((TABLE_NAME IN ('assignments','submissions','tasks','task_outbox','submission_idempotency') AND (REFERENCED_TABLE_NAME IS NOT NULL OR REFERENCED_TABLE_SCHEMA<>TABLE_SCHEMA))
			OR (TABLE_NAME IN ('material_idempotency','material_chunks') AND REFERENCED_TABLE_NAME='materials'))`)
	if err != nil {
		return err
	}
	for _, table := range tables {
		// Partial repair skips absent tables. The caller checks that normal validation finds every table.
		if len(engines[table]) == 0 {
			continue
		}
		expected := assignmentTables[table]
		if expected == nil {
			expected = materialForeignKeyGroups[table]
		}
		if !equal(groupedKeys[table], expected) {
			return ErrState
		}
	}
	return nil
}
