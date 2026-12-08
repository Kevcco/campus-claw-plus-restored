package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

// PracticeSource pins a scoring item to the feedback and rubric used when the
// teacher selected it. Labels are provided only by the candidate lookup.
type PracticeSource struct {
	SubmissionID       string `json:"submission_id"`
	PublicationVersion uint64 `json:"publication_version"`
	CriterionID        string `json:"criterion_id"`
	RubricVersion      uint64 `json:"rubric_version"`
	Title              string `json:"title"`
	Description        string `json:"description"`
}
type PracticeStudent struct {
	StudentID string           `json:"student_id"`
	Name      string           `json:"name"`
	Sources   []PracticeSource `json:"sources"`
}
type PracticeCandidatesPage struct {
	AsOf  string            `json:"as_of"`
	Page  int               `json:"page"`
	Total int               `json:"total"`
	Items []PracticeStudent `json:"items"`
}
type PracticeQuestion struct {
	Text      string `json:"text"`
	Criterion string `json:"criterion"`
	MaxScore  int    `json:"max_score"`
}
type PracticeDraftInput struct {
	ExpectedVersion uint64             `json:"expected_version,omitempty"`
	Subject         string             `json:"subject"`
	Topic           string             `json:"topic"`
	Days            string             `json:"days"`
	AsOf            string             `json:"as_of"`
	Title           string             `json:"title"`
	Deadline        string             `json:"deadline"`
	Questions       []PracticeQuestion `json:"questions"`
	Students        []PracticeStudent  `json:"students"`
	MaterialID      string             `json:"material_id"`
	MaterialVersion int                `json:"material_version"`
}
type PracticeDraftView struct {
	PracticeDraftInput
	ID           string `json:"id"`
	Version      uint64 `json:"version"`
	AssignmentID string `json:"assignment_id"`
}
type PracticeDraftList struct {
	Items []PracticeDraftView `json:"items"`
	Page  int                 `json:"page"`
	Total int                 `json:"total"`
}

func practiceTx(ctx context.Context, db *sql.DB, p identity.Principal, teacher, write bool) (*sql.Tx, error) {
	if teacher && p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	opts := &sql.TxOptions{ReadOnly: !write, Isolation: sql.LevelRepeatableRead}
	if write {
		opts.Isolation = sql.LevelSerializable
	}
	tx, err := db.BeginTx(ctx, opts)
	if err != nil {
		return nil, err
	}
	if err = journeyAccess(ctx, tx, p); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}
func validPracticeScope(subject, topic, days string) bool {
	return subject != "" && validLearningLabel(subject, 40) && topic != "" && validLearningLabel(topic, 60) && (days == "7" || days == "30")
}
func practiceWindow(ctx context.Context, tx *sql.Tx, stamp, days string) (time.Time, time.Time, error) {
	var now time.Time
	if err := tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(3)").Scan(&now); err != nil {
		return time.Time{}, time.Time{}, err
	}
	at := now
	if stamp != "" {
		t, err := time.Parse(time.RFC3339Nano, stamp)
		if err != nil || t.After(now) || t.Year() < 1001 {
			return time.Time{}, time.Time{}, identity.ErrInvalid
		}
		at = t.UTC()
	}
	n, _ := strconv.Atoi(days)
	return at.AddDate(0, 0, -n), at, nil
}

const practiceEvidence = `WITH evidence AS (
 SELECT s.student_id, u.username, s.id submission_id,h.version publication_version,
 i.criterion criterion_id,COALESCE(j.rubric_version,1) rubric_version,a.title,i.description` +
	journeyPublications + journeyItems + `
 JOIN class_memberships cm ON cm.class_id=s.class_id AND cm.user_id=s.student_id AND cm.active
 JOIN users u ON u.id=s.student_id AND u.role='student' AND u.enabled
 JOIN learning_assignment_subjects l ON l.assignment_id=a.id AND l.class_id=s.class_id
 JOIN learning_criterion_topics k ON k.assignment_id=a.id AND k.class_id=s.class_id
 AND k.assignment_version=s.assignment_version AND k.rubric_version=COALESCE(j.rubric_version,1) AND k.criterion_id=i.criterion
 WHERE s.class_id=? AND l.subject=? AND k.topic=? AND i.score<i.maximum AND h.published_at BETWEEN ? AND ?`

func practiceStudents(rows *sql.Rows) ([]PracticeStudent, error) {
	defer rows.Close()
	students := []PracticeStudent{}
	for rows.Next() {
		var id, name string
		var src PracticeSource
		if err := rows.Scan(&id, &name, &src.SubmissionID, &src.PublicationVersion, &src.CriterionID, &src.RubricVersion, &src.Title, &src.Description); err != nil {
			return nil, err
		}
		if len(students) == 0 || students[len(students)-1].StudentID != id {
			students = append(students, PracticeStudent{StudentID: id, Name: name})
		}
		cur := &students[len(students)-1]
		cur.Sources = append(cur.Sources, src)
	}
	return students, rows.Err()
}
func (s Store) PracticeCandidates(ctx context.Context, p identity.Principal, subject, topic, days, asOf string, page int) (out PracticeCandidatesPage, err error) {
	if !validPracticeScope(subject, topic, days) || page < 1 || page > 1000000 {
		return out, identity.ErrInvalid
	}
	tx, err := practiceTx(ctx, s.DB, p, true, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	start, end, err := practiceWindow(ctx, tx, asOf, days)
	if err != nil {
		return out, err
	}
	args := []any{p.ClassID, subject, topic, start, end}
	out.AsOf = end.UTC().Format(time.RFC3339Nano)
	out.Page = page
	if err = tx.QueryRowContext(ctx, practiceEvidence+") SELECT COUNT(DISTINCT student_id) FROM evidence", args...).Scan(&out.Total); err != nil {
		return out, err
	}
	query := practiceEvidence + `), selected AS (SELECT DISTINCT student_id FROM evidence ORDER BY student_id LIMIT 20 OFFSET ?)
 SELECT e.* FROM evidence e JOIN selected z ON z.student_id=e.student_id ORDER BY e.student_id,e.submission_id,e.criterion_id`
	rows, err := tx.QueryContext(ctx, query, append(args, (page-1)*20)...)
	if err != nil {
		return out, err
	}
	out.Items, err = practiceStudents(rows)
	if err != nil {
		return out, err
	}
	return out, tx.Commit()
}

func validPracticeInput(in PracticeDraftInput) bool {
	if !validPracticeScope(in.Subject, in.Topic, in.Days) || in.AsOf == "" || !materials.Text(in.Title, 0, 200) || len(in.Questions) > 2 {
		return false
	}
	if (in.MaterialID == "") != (in.MaterialVersion == 0) || in.MaterialVersion < 0 || in.MaterialID != "" && !materials.ValidID(in.MaterialID) {
		return false
	}
	if in.Deadline != "" {
		if _, err := time.Parse(time.RFC3339Nano, in.Deadline); err != nil {
			return false
		}
	}
	for _, q := range in.Questions {
		if !q.validFields() {
			return false
		}
	}
	seen := map[string]bool{}
	for _, student := range in.Students {
		if !materials.ValidID(student.StudentID) || seen[student.StudentID] || len(student.Sources) == 0 {
			return false
		}
		seen[student.StudentID] = true
		seenSource := map[PracticeSource]bool{}
		for _, src := range student.Sources {
			src.Title = ""
			src.Description = ""
			if !materials.ValidID(src.SubmissionID) || !materials.ValidID(src.CriterionID) || src.PublicationVersion < 2 || src.RubricVersion == 0 || seenSource[src] {
				return false
			}
			seenSource[src] = true
		}
	}
	return true
}

type practiceScanner interface{ Scan(...any) error }

const practiceDraftCols = "id,version,COALESCE(CAST(assignment_id AS CHAR),''),body"

func scanPracticeDraft(row practiceScanner) (v PracticeDraftView, err error) {
	var raw []byte
	if err = row.Scan(&v.ID, &v.Version, &v.AssignmentID, &raw); err != nil {
		return v, readError(err)
	}
	err = json.Unmarshal(raw, &v.PracticeDraftInput)
	return v, err
}
func getPracticeDraft(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, lock bool) (PracticeDraftView, error) {
	q := "SELECT " + practiceDraftCols + " FROM practice_drafts WHERE id=? AND teacher_id=? AND class_id=?"
	if lock {
		q += " FOR UPDATE"
	}
	return scanPracticeDraft(tx.QueryRowContext(ctx, q, id, p.UserID, p.ClassID))
}
func (s Store) PracticeDraft(ctx context.Context, p identity.Principal, id string) (v PracticeDraftView, err error) {
	tx, err := practiceTx(ctx, s.DB, p, true, false)
	if err != nil {
		return v, err
	}
	defer tx.Rollback()
	if v, err = getPracticeDraft(ctx, tx, p, id, false); err != nil {
		return v, err
	}
	return v, tx.Commit()
}
func (s Store) PracticeDrafts(ctx context.Context, p identity.Principal, page int) (out PracticeDraftList, err error) {
	if page < 1 || page > 1000000 {
		return out, identity.ErrInvalid
	}
	tx, err := practiceTx(ctx, s.DB, p, true, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	out.Items = []PracticeDraftView{}
	out.Page = page
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_drafts WHERE teacher_id=? AND class_id=?", p.UserID, p.ClassID).Scan(&out.Total); err != nil {
		return out, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+practiceDraftCols+" FROM practice_drafts WHERE teacher_id=? AND class_id=? ORDER BY id DESC LIMIT 20 OFFSET ?", p.UserID, p.ClassID, (page-1)*20)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		v, err := scanPracticeDraft(rows)
		if err != nil {
			return out, err
		}
		out.Items = append(out.Items, v)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	return out, tx.Commit()
}
func (s Store) SavePracticeDraft(ctx context.Context, p identity.Principal, id string, in PracticeDraftInput) (out PracticeDraftView, err error) {
	if !validPracticeInput(in) {
		return out, identity.ErrInvalid
	}
	tx, err := practiceTx(ctx, s.DB, p, true, true)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if _, _, err = practiceWindow(ctx, tx, in.AsOf, in.Days); err != nil {
		return out, err
	}
	expected := in.ExpectedVersion
	in.ExpectedVersion = 0
	if in.Students == nil {
		in.Students = []PracticeStudent{}
	}
	if in.Questions == nil {
		in.Questions = []PracticeQuestion{}
	}
	// Saved drafts retain references, not snapshots of later retractable feedback.
	for i := range in.Students {
		for j := range in.Students[i].Sources {
			in.Students[i].Sources[j].Title = ""
			in.Students[i].Sources[j].Description = ""
		}
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return out, err
	}
	if id == "" {
		if expected != 0 {
			return out, identity.ErrInvalid
		}
		res, err := tx.ExecContext(ctx, "INSERT INTO practice_drafts(teacher_id,class_id,body) VALUES(?,?,?)", p.UserID, p.ClassID, raw)
		if err != nil {
			return out, err
		}
		n, err := res.LastInsertId()
		if err != nil {
			return out, err
		}
		id = strconv.FormatInt(n, 10)
	} else {
		v, err := getPracticeDraft(ctx, tx, p, id, true)
		if err != nil {
			return out, err
		}
		if v.AssignmentID != "" || v.Version != expected {
			return out, identity.ErrConflict
		}
		if _, err = tx.ExecContext(ctx, "UPDATE practice_drafts SET body=?,version=version+1 WHERE id=?", raw, id); err != nil {
			return out, err
		}
	}
	out, err = getPracticeDraft(ctx, tx, p, id, false)
	if err != nil {
		return out, err
	}
	return out, tx.Commit()
}
func (q PracticeQuestion) validFields() bool {
	return utf8.ValidString(q.Text) && utf8.RuneCountInString(q.Text) <= 8000 &&
		utf8.ValidString(q.Criterion) && utf8.RuneCountInString(q.Criterion) <= 300 &&
		q.MaxScore >= 0 && q.MaxScore <= 100000
}

func practiceQuestionReady(q PracticeQuestion) bool {
	return q.validFields() && strings.TrimSpace(q.Text) != "" && strings.TrimSpace(q.Criterion) != "" && q.MaxScore > 0
}
