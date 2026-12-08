// Package assignmentaccess defines which assignments are visible in a classroom.
package assignmentaccess

import (
	"context"
	"database/sql"
	"errors"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// Scope is applied before pagination, counts and direct-ID reads. Assignment
// queries use "a" as their table alias. Callers have already checked membership.
func Scope(p identity.Principal) (string, []any) {
	where := "a.class_id=?"
	args := []any{p.ClassID}
	if p.Role == "student" {
		where += ` AND (NOT EXISTS (SELECT 1 FROM practice_assignments pa WHERE pa.assignment_id=a.id)
 OR EXISTS (SELECT 1 FROM practice_recipients pr WHERE pr.assignment_id=a.id AND pr.class_id=a.class_id AND pr.student_id=?))`
		args = append(args, p.UserID)
	}
	return where, args
}

// Standalone installations use the original, offline-provisioned assignment
// schema. Check for the classroom extension in the current database, not an
// application flag: a standalone API can also be pointed at an upgraded DB.
// Any sign of the extension requires the full predicate; a partial install
// results in a database error instead of granting whole-class access.
func CompatibleScope(ctx context.Context, tx *sql.Tx, p identity.Principal) (string, []any, error) {
	if p.Role == "student" {
		var installed bool
		err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM information_schema.tables
 WHERE table_schema=DATABASE() AND table_name IN ('assistant_conversations','practice_assignments','practice_recipients'))`).Scan(&installed)
		if err != nil {
			return "", nil, err
		}
		if !installed {
			// MySQL hides tables without grants in information_schema. A denied
			// SELECT must not be mistaken for an old installation: only an
			// actual "no such table" from the server permits this fallback.
			rows, probeErr := tx.QueryContext(ctx, "SELECT assignment_id FROM practice_assignments LIMIT 0")
			if probeErr == nil {
				if err := rows.Close(); err != nil {
					return "", nil, err
				}
				where, args := Scope(p)
				return where, args, nil
			}
			var dbErr *mysql.MySQLError
			if !errors.As(probeErr, &dbErr) || dbErr.Number != 1146 {
				return "", nil, probeErr
			}
			return "a.class_id=?", []any{p.ClassID}, nil
		}
	}
	where, args := Scope(p)
	return where, args, nil
}
