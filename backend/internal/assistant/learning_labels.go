package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

type LabelChange struct{ Previous, Value string }

type SubjectLabel struct {
	Subject string `json:"subject"`
}
type TopicLabel struct {
	Topic string `json:"topic"`
}
type TaggedCriterion struct {
	ID          string `json:"criterion_id"`
	Description string `json:"description"`
	Topic       string `json:"topic"`
}
type RubricTopics struct {
	Items []TaggedCriterion `json:"items"`
}

func validLearningLabel(value string, max int) bool {
	return value == strings.TrimSpace(value) && value != "待归类" && materials.Text(value, 0, max)
}

func ValidSubject(value string) bool {
	return validLearningLabel(value, 40)
}

// Lock the owning assignment before comparing a prior label, including absent
// labels. A retry after a lost response succeeds when the desired value matches.
func (s Store) AssignmentLabels(ctx context.Context, p identity.Principal, assignment, rubric, criterion string, change *LabelChange) (any, error) {
	if p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	limit := 40
	if rubric != "" {
		limit = 60
	}
	if change != nil && (!validLearningLabel(change.Value, limit) || !validLearningLabel(change.Previous, limit)) {
		return nil, identity.ErrInvalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	query := "SELECT a.version FROM assignments a WHERE a.id=? AND a.teacher_id=? AND a.class_id=? AND " + active
	if change != nil {
		query += " FOR UPDATE"
	}
	var assignmentVersion int64
	if err = tx.QueryRowContext(ctx, query, access(p, assignment)...).Scan(&assignmentVersion); err != nil {
		return nil, readError(err)
	}

	var out any
	if rubric == "" {
		var previous string
		err = tx.QueryRowContext(ctx, "SELECT subject FROM learning_assignment_subjects WHERE assignment_id=? AND class_id=?", assignment, p.ClassID).Scan(&previous)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if change != nil && change.Value != previous {
			if change.Previous != previous {
				return nil, identity.ErrConflict
			}
			if change.Value == "" {
				_, err = tx.ExecContext(ctx, "DELETE FROM learning_assignment_subjects WHERE assignment_id=? AND class_id=?", assignment, p.ClassID)
			} else {
				_, err = tx.ExecContext(ctx, "INSERT INTO learning_assignment_subjects(assignment_id,class_id,subject) VALUES(?,?,?) ON DUPLICATE KEY UPDATE subject=?", assignment, p.ClassID, change.Value, change.Value)
			}
			if err != nil {
				return nil, err
			}
			previous = change.Value
		}
		out = SubjectLabel{previous}
	} else {
		out, err = criterionLabels(ctx, tx, p.ClassID, assignment, assignmentVersion, rubric, criterion, change)
		if err != nil {
			return nil, err
		}
	}
	return out, tx.Commit()
}

func criterionLabels(ctx context.Context, tx *sql.Tx, classID, assignment string, version int64, rubric, criterion string, change *LabelChange) (any, error) {
	args := []any{assignment, classID, version, rubric}
	var raw []byte
	err := tx.QueryRowContext(ctx, "SELECT criteria FROM assignment_rubrics WHERE assignment_id=? AND class_id=? AND assignment_version=? AND rubric_version=?", args...).Scan(&raw)
	if err != nil {
		return nil, readError(err)
	}
	var criteria []struct {
		ID          string `json:"criterion_id"`
		Description string `json:"description"`
	}
	if err = json.Unmarshal(raw, &criteria); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT criterion_id,topic FROM learning_criterion_topics WHERE assignment_id=? AND class_id=? AND assignment_version=? AND rubric_version=?", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	topics := map[string]string{}
	for rows.Next() {
		var id, value string
		if err = rows.Scan(&id, &value); err != nil {
			return nil, err
		}
		topics[id] = value
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	out := RubricTopics{Items: make([]TaggedCriterion, 0, len(criteria))}
	for _, item := range criteria {
		previous := topics[item.ID]
		if change != nil && criterion == item.ID {
			if previous == change.Value {
				return TopicLabel{previous}, nil
			}
			if previous != change.Previous {
				return nil, identity.ErrConflict
			}
			updateArgs := append(args, criterion)
			if change.Value == "" {
				_, err = tx.ExecContext(ctx, "DELETE FROM learning_criterion_topics WHERE assignment_id=? AND class_id=? AND assignment_version=? AND rubric_version=? AND criterion_id=?", updateArgs...)
			} else {
				_, err = tx.ExecContext(ctx, "INSERT INTO learning_criterion_topics(assignment_id,class_id,assignment_version,rubric_version,criterion_id,topic) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE topic=?", append(updateArgs, change.Value, change.Value)...)
			}
			return TopicLabel{change.Value}, err
		}
		out.Items = append(out.Items, TaggedCriterion{item.ID, item.Description, previous})
	}
	if change != nil {
		return nil, identity.ErrNotFound
	}
	return out, nil
}
