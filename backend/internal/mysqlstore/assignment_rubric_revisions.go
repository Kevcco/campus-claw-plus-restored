package mysqlstore

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed assignment_rubric_revisions.sql
var rubricRevisionDDL string

func (s *Store) rubricRevisionConstraint(ctx context.Context) (string, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT c.CONSTRAINT_NAME,c.CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS c
 JOIN information_schema.TABLE_CONSTRAINTS t USING(CONSTRAINT_SCHEMA,CONSTRAINT_NAME)
 WHERE t.TABLE_SCHEMA=DATABASE() AND t.TABLE_NAME='assignment_rubrics'
 AND c.CONSTRAINT_NAME IN ('ck_grading_rubric_version','ck_grading_rubric_revision') AND t.ENFORCED='YES'`)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	name, clause, count := "", "", 0
	for rows.Next() {
		if err = rows.Scan(&name, &clause); err != nil {
			return "", err
		}
		count++
	}
	if err = rows.Err(); err != nil {
		return "", err
	}
	clause = strings.NewReplacer("`", "", "(", "", ")", "", " ", "", "\n", "", "\t", "").Replace(strings.ToLower(clause))
	if count == 1 && name == "ck_grading_rubric_version" && clause == "rubric_version=1" {
		return "legacy", nil
	}
	if count == 1 && name == "ck_grading_rubric_revision" && clause == "rubric_version>=1andrubric_version<=9007199254740991" {
		return "revisions", nil
	}
	return "", identity.ErrUnavailable
}

func (s *Store) installRubricRevisions(ctx context.Context) error {
	state, err := s.rubricRevisionConstraint(ctx)
	if err != nil {
		return err
	}
	if state == "legacy" {
		_, err = s.DB.ExecContext(ctx, rubricRevisionDDL)
	}
	return err
}

func (s *Store) UpdateAssignmentRubric(ctx context.Context, p identity.Principal, id string, input assignmentgrading.RubricInput, expected uint64) (out assignmentgrading.RubricView, err error) {
	if err = assignments.Action(p, "teacher"); err != nil {
		return
	}
	if !assignments.ValidID(id) || !input.Valid() || expected < 1 || expected >= 9007199254740991 {
		return out, identity.ErrInvalid
	}
	err = s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		a, e := visibleAssignment(ctx, tx, p, id, true)
		if e != nil {
			return e
		}
		if a.TeacherID != p.UserID {
			return identity.ErrForbidden
		}
		if a.Version != input.AssignmentVersion {
			return identity.ErrConflict
		}
		var latest uint64
		e = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(rubric_version),0) FROM assignment_rubrics WHERE assignment_id=? AND class_id=? AND assignment_version=?", id, p.ClassID, a.Version).Scan(&latest)
		if e != nil {
			return materialError(ctx, e)
		}
		if latest != expected {
			return identity.ErrConflict
		}
		raw, e := json.Marshal(input.Criteria)
		if e != nil {
			return identity.ErrInvalid
		}
		_, e = tx.ExecContext(ctx, "INSERT INTO assignment_rubrics(assignment_id,class_id,assignment_version,rubric_version,criteria) VALUES(?,?,?,?,?)", id, p.ClassID, a.Version, latest+1, raw)
		out = assignmentgrading.RubricView{AssignmentVersion: a.Version, RubricVersion: latest + 1, Criteria: input.Criteria}
		return materialError(ctx, e)
	})
	return
}
