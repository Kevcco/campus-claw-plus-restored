package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

type PracticePublished struct {
	AssignmentID string `json:"assignment_id"`
}

// PracticeSelectionConflict only identifies previously selected students.
type PracticeSelectionConflict struct {
	StudentIDs []string
}

func (e *PracticeSelectionConflict) Unwrap() error { return identity.ErrConflict }
func (e *PracticeSelectionConflict) Error() string {
	n := len(e.StudentIDs)
	ids := strings.Join(e.StudentIDs[:min(n, 8)], "、")
	if n > 8 {
		ids += fmt.Sprintf(" 等 %d 人", n)
	}
	return "学生编号 " + ids + " 的扣分依据或在班状态已更新，请刷新候选名单并重新确认。"
}

type practiceCriterion struct {
	ID          string `json:"criterion_id"`
	Description string `json:"description"`
	MaxScore    int    `json:"max_score"`
}

func validatePracticeSelections(ctx context.Context, tx *sql.Tx, class string, v PracticeDraftView, start, end time.Time) error {
	// A single indexed round trip per batch, covering all selected students, not
	// merely the records on the current candidate page.
	args := []any{class, v.Subject, v.Topic, start, end}
	placeholders := make([]string, len(v.Students))
	for i, student := range v.Students {
		placeholders[i] = "?"
		args = append(args, student.StudentID)
	}
	rows, err := tx.QueryContext(ctx, practiceEvidence+" AND s.student_id IN ("+strings.Join(placeholders, ",")+")) SELECT * FROM evidence ORDER BY student_id,submission_id,criterion_id", args...)
	if err != nil {
		return err
	}
	current, err := practiceStudents(rows)
	if err != nil {
		return err
	}
	evidence := map[string]map[PracticeSource]bool{}
	for _, student := range current {
		set := map[PracticeSource]bool{}
		evidence[student.StudentID] = set
		for _, src := range student.Sources {
			src.Title = ""
			src.Description = ""
			set[src] = true
		}
	}
	var changed []string
	for _, student := range v.Students {
		set := evidence[student.StudentID]
		if len(set) != len(student.Sources) {
			changed = append(changed, student.StudentID)
			continue
		}
		for _, src := range student.Sources {
			src.Title = ""
			src.Description = ""
			if !set[src] {
				changed = append(changed, student.StudentID)
				break
			}
		}
	}
	if len(changed) > 0 {
		return &PracticeSelectionConflict{StudentIDs: changed}
	}
	return nil
}

func (s Store) PublishPractice(ctx context.Context, p identity.Principal, id, key string, version uint64) (out PracticePublished, err error) {
	if !materials.ValidKey(key) || version == 0 {
		return out, identity.ErrInvalid
	}
	tx, err := practiceTx(ctx, s.DB, p, true, true)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	draft, err := getPracticeDraft(ctx, tx, p, id, true)
	if err != nil {
		return out, err
	}
	if version != draft.Version {
		return out, identity.ErrConflict
	}
	if draft.AssignmentID != "" {
		var stored string
		if err = tx.QueryRowContext(ctx, "SELECT publish_key FROM practice_drafts WHERE id=?", id).Scan(&stored); err != nil {
			return out, err
		}
		if stored != key {
			return out, identity.ErrConflict
		}
		return PracticePublished{draft.AssignmentID}, tx.Commit()
	}
	deadline, err := time.Parse(time.RFC3339Nano, draft.Deadline)
	if err != nil || deadline.Year() < 1001 || deadline.Year() > 9999 || strings.TrimSpace(draft.Title) == "" || len(draft.Questions) == 0 || len(draft.Students) == 0 {
		return out, identity.ErrInvalid
	}
	var body strings.Builder
	criteria := []practiceCriterion{}
	total := 0
	for i, q := range draft.Questions {
		if !practiceQuestionReady(q) {
			return out, identity.ErrInvalid
		}
		if i > 0 {
			body.WriteString("\n\n")
		}
		fmt.Fprintf(&body, "%d. %s", i+1, q.Text)
		total += q.MaxScore
		criteria = append(criteria, practiceCriterion{strconv.Itoa(i + 1), q.Criterion, q.MaxScore})
	}
	if total > 100000 {
		return out, identity.ErrInvalid
	}
	start, end, err := practiceWindow(ctx, tx, draft.AsOf, draft.Days)
	if err != nil {
		return out, err
	}
	if err = validatePracticeSelections(ctx, tx, p.ClassID, draft, start, end); err != nil {
		return out, err
	}
	if draft.MaterialID != "" {
		var n int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM materials WHERE id=? AND class_id=? AND version=? AND index_status='ready'", draft.MaterialID, p.ClassID, draft.MaterialVersion).Scan(&n); err != nil {
			return out, err
		}
		if n != 1 {
			return out, identity.ErrConflict
		}
	}
	deadline = deadline.UTC().Truncate(time.Millisecond)
	res, err := tx.ExecContext(ctx, `INSERT INTO assignments(class_id,teacher_id,title,description,deadline,version,created_at)
 SELECT ?,?,?,?,?,1,UTC_TIMESTAMP(3) WHERE ?>UTC_TIMESTAMP(3)`, p.ClassID, p.UserID, draft.Title, body.String(), deadline, deadline)
	if err != nil {
		return out, err
	}
	inserted, err := res.RowsAffected()
	if err != nil {
		return out, err
	}
	if inserted != 1 {
		return out, identity.ErrInvalid
	}
	newID, err := res.LastInsertId()
	if err != nil {
		return out, err
	}
	a := strconv.FormatInt(newID, 10)
	if _, err = tx.ExecContext(ctx, "INSERT INTO practice_assignments(assignment_id,class_id) VALUES(?,?)", a, p.ClassID); err != nil {
		return out, err
	}
	rubric, err := json.Marshal(criteria)
	if err != nil {
		return out, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO assignment_rubrics(assignment_id,class_id,assignment_version,rubric_version,criteria) VALUES(?,?,1,1,?)", a, p.ClassID, rubric); err != nil {
		return out, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO learning_assignment_subjects(assignment_id,class_id,subject) VALUES(?,?,?)", a, p.ClassID, draft.Subject); err != nil {
		return out, err
	}
	for _, c := range criteria {
		if _, err = tx.ExecContext(ctx, "INSERT INTO learning_criterion_topics(assignment_id,class_id,assignment_version,rubric_version,criterion_id,topic) VALUES(?,?,1,1,?,?)", a, p.ClassID, c.ID, draft.Topic); err != nil {
			return out, err
		}
	}
	for _, student := range draft.Students {
		if _, err = tx.ExecContext(ctx, "INSERT INTO practice_recipients(assignment_id,class_id,student_id) VALUES(?,?,?)", a, p.ClassID, student.StudentID); err != nil {
			return out, err
		}
		for _, src := range student.Sources {
			if _, err = tx.ExecContext(ctx, "INSERT INTO practice_origins(assignment_id,class_id,student_id,submission_id,publication_version,criterion_id,rubric_version) VALUES(?,?,?,?,?,?,?)", a, p.ClassID, student.StudentID, src.SubmissionID, src.PublicationVersion, src.CriterionID, src.RubricVersion); err != nil {
				return out, err
			}
		}
	}
	if _, err = tx.ExecContext(ctx, "UPDATE practice_drafts SET assignment_id=?,publish_key=? WHERE id=?", a, key, id); err != nil {
		var dup *mysql.MySQLError
		if errors.As(err, &dup) && dup.Number == 1062 {
			return out, identity.ErrConflict
		}
		return out, err
	}
	return PracticePublished{a}, tx.Commit()
}
