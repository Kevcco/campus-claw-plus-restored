package assistant

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

type InsightsFilter struct {
	Days, State, Detail string
	Page                int
	Subject, Topic      *string
}

type InsightTotals struct {
	Mistakes      int `json:"mistakes"`
	Corrected     int `json:"corrected"`
	Passed        int `json:"passed"`
	NeedsPractice int `json:"needs_practice"`
	Uncertain     int `json:"uncertain"`
	Unreviewed    int `json:"unreviewed"`
}
type SubjectInsight struct {
	Subject     string `json:"subject"`
	Students    int    `json:"students"`
	Assignments int    `json:"assignments"`
	Mistakes    int    `json:"mistakes"`
	Corrected   int    `json:"corrected"`
}
type TopicInsight struct {
	Subject   string `json:"subject"`
	Topic     string `json:"topic"`
	Mistakes  int    `json:"mistakes"`
	Corrected int    `json:"corrected"`
}
type InsightItem struct {
	SubmissionID       string  `json:"submission_id"`
	AssignmentID       string  `json:"assignment_id"`
	Title              string  `json:"title"`
	PublicationVersion uint64  `json:"publication_version"`
	CriterionID        string  `json:"criterion_id"`
	Description        string  `json:"description"`
	Score              int     `json:"score"`
	MaxScore           int     `json:"max_score"`
	Subject            string  `json:"subject"`
	Topic              string  `json:"topic"`
	PublishedAt        *string `json:"published_at"`
	Corrected          bool    `json:"corrected"`
	CorrectedAt        *string `json:"corrected_at"`
	RecheckResult      string  `json:"recheck_result"`
	RecheckedAt        *string `json:"rechecked_at"`
}
type InsightsPage struct {
	AsOf     string           `json:"as_of"`
	Days     string           `json:"days"`
	Page     int              `json:"page"`
	Total    int              `json:"total"`
	Totals   InsightTotals    `json:"totals"`
	Subjects []SubjectInsight `json:"subjects"`
	Topics   []TopicInsight   `json:"topics"`
	Items    []InsightItem    `json:"items"`
}

// Only the head publication can supply a scoring item. An assessment is counted
// under exactly the submission, owner, class, criterion and feedback version it assessed.
const insightRows = `WITH items AS (
 SELECT s.id submission_id,s.student_id,a.id assignment_id,a.title,h.version publication_version,
 h.published_at,i.criterion,i.description,i.score,i.maximum,i.score<i.maximum mistake,
 COALESCE(l.subject,'') subject,COALESCE(k.topic,'') topic,pc.version IS NOT NULL corrected,
 COALESCE(r.result,'') result,r.updated_at rechecked_at` +
	journeyPublications + journeyItems + `
 LEFT JOIN learning_assignment_subjects l ON l.assignment_id=a.id AND l.class_id=s.class_id
 LEFT JOIN learning_criterion_topics k ON k.assignment_id=a.id AND k.class_id=s.class_id
 AND k.assignment_version=s.assignment_version AND k.rubric_version=COALESCE(j.rubric_version,1) AND k.criterion_id=i.criterion
 LEFT JOIN student_review_rechecks r ON r.id=(
 SELECT last_r.id FROM student_review_rechecks last_r
 WHERE last_r.class_id=s.class_id AND last_r.user_id=s.student_id AND last_r.submission_id=s.id
 AND last_r.publication_version=h.version AND last_r.criterion_id=i.criterion AND last_r.state='reviewed'
 ORDER BY last_r.updated_at DESC,last_r.id DESC LIMIT 1)
 WHERE s.class_id=?`

// Metadata and authorisation are read in the same database snapshot as both
// aggregates and details. Empty subject/topic are valid filters for unclassified work.
func (s Store) LearningInsights(ctx context.Context, p identity.Principal, f InsightsFilter) (out InsightsPage, err error) {
	if err = materials.Readable(p); err != nil {
		return
	}
	if !f.valid() {
		return out, identity.ErrInvalid
	}
	out = InsightsPage{Days: f.Days, Page: f.Page, Subjects: []SubjectInsight{}, Topics: []TopicInsight{}, Items: []InsightItem{}}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return
	}
	defer tx.Rollback()
	if err = journeyAccess(ctx, tx, p); err != nil {
		return
	}
	var at time.Time
	if err = tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(3)").Scan(&at); err != nil {
		return
	}
	out.AsOf = at.UTC().Format(time.RFC3339Nano)
	base, args := insightRows, []any{p.ClassID}
	if p.Role == "student" {
		base += " AND s.student_id=?"
		args = append(args, p.UserID)
	}
	if f.Days != "all" {
		days := 7
		if f.Days == "30" {
			days = 30
		}
		base += " AND h.published_at>=? AND h.published_at<=?"
		args = append(args, at.UTC().AddDate(0, 0, -days), at.UTC())
	}
	base += ") "
	if err = out.summarize(ctx, tx, base, args); err != nil {
		return
	}
	conditions, detailArgs := f.details()
	detailArgs = append(append([]any{}, args...), detailArgs...)
	if err = tx.QueryRowContext(ctx, base+"SELECT COUNT(*) FROM items WHERE "+conditions, detailArgs...).Scan(&out.Total); err != nil {
		return
	}
	query := base + `SELECT submission_id,assignment_id,title,publication_version,criterion,description,score,maximum,subject,topic,
 DATE_FORMAT(published_at,'%Y-%m-%dT%H:%i:%s.%fZ'),corrected,result,DATE_FORMAT(rechecked_at,'%Y-%m-%dT%H:%i:%s.%fZ'),
 (SELECT MAX(JSON_UNQUOTE(JSON_EXTRACT(cr.receipt,'$.saved_at'))) FROM correction_receipts cr WHERE cr.submission_id=items.submission_id
 AND cr.publication_version=items.publication_version AND cr.criterion_id=items.criterion)
 FROM items WHERE ` + conditions + " ORDER BY published_at DESC,submission_id DESC,CAST(criterion AS UNSIGNED) LIMIT 20 OFFSET ?"
	rows, err := tx.QueryContext(ctx, query, append(detailArgs, (f.Page-1)*20)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var v InsightItem
		if err = rows.Scan(&v.SubmissionID, &v.AssignmentID, &v.Title, &v.PublicationVersion, &v.CriterionID, &v.Description, &v.Score, &v.MaxScore, &v.Subject, &v.Topic, &v.PublishedAt, &v.Corrected, &v.RecheckResult, &v.RecheckedAt, &v.CorrectedAt); err != nil {
			return
		}
		out.Items = append(out.Items, v)
	}
	if err = rows.Err(); err != nil {
		return
	}
	return out, tx.Commit()
}

func (o *InsightsPage) summarize(ctx context.Context, tx *sql.Tx, base string, args []any) error {
	rows, err := tx.QueryContext(ctx, base+`SELECT subject,COUNT(DISTINCT student_id),COUNT(DISTINCT assignment_id),SUM(mistake),
 SUM(mistake AND corrected),SUM(mistake AND result='passed'),SUM(mistake AND result='needs_practice'),
 SUM(mistake AND result='uncertain'),SUM(mistake AND result='') FROM items GROUP BY subject ORDER BY subject`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var v SubjectInsight
		var passed, needs, uncertain, unreviewed int
		if err = rows.Scan(&v.Subject, &v.Students, &v.Assignments, &v.Mistakes, &v.Corrected, &passed, &needs, &uncertain, &unreviewed); err != nil {
			return err
		}
		o.Subjects = append(o.Subjects, v)
		o.Totals.Mistakes += v.Mistakes
		o.Totals.Corrected += v.Corrected
		o.Totals.Passed += passed
		o.Totals.NeedsPractice += needs
		o.Totals.Uncertain += uncertain
		o.Totals.Unreviewed += unreviewed
	}
	if err = rows.Err(); err != nil {
		return err
	}
	topics, err := tx.QueryContext(ctx, base+"SELECT subject,topic,COUNT(*),SUM(corrected) FROM items WHERE mistake GROUP BY subject,topic ORDER BY COUNT(*) DESC,subject,topic", args...)
	if err != nil {
		return err
	}
	defer topics.Close()
	for topics.Next() {
		var v TopicInsight
		if err = topics.Scan(&v.Subject, &v.Topic, &v.Mistakes, &v.Corrected); err != nil {
			return err
		}
		o.Topics = append(o.Topics, v)
	}
	return topics.Err()
}

var insightStates = map[string]string{"": "TRUE", "corrected": "mistake AND corrected", "pending": "mistake AND NOT corrected",
	"passed": "mistake AND result='passed'", "needs_practice": "mistake AND result='needs_practice'", "uncertain": "mistake AND result='uncertain'", "unreviewed": "mistake AND result=''"}

func (f InsightsFilter) valid() bool {
	_, ok := insightStates[f.State]
	return ok && (f.Days == "7" || f.Days == "30" || f.Days == "all") && (f.Detail == "all" || f.Detail == "mistakes") && f.Page >= 1 && f.Page <= 1_000_000 &&
		(f.Subject == nil || *f.Subject == "" || materials.Text(*f.Subject, 1, 40)) && (f.Topic == nil || *f.Topic == "" || materials.Text(*f.Topic, 1, 60))
}
func (f InsightsFilter) details() (string, []any) {
	where := []string{insightStates[f.State]}
	var args []any
	if f.Detail == "mistakes" {
		where = append(where, "mistake")
	}
	if f.Subject != nil {
		where = append(where, "subject=?")
		args = append(args, *f.Subject)
	}
	if f.Topic != nil {
		where = append(where, "topic=?")
		args = append(args, *f.Topic)
	}
	return strings.Join(where, " AND "), args
}
