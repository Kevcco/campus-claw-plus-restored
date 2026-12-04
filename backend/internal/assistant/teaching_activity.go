package assistant

import (
	"context"
	"database/sql"
	"net/url"
	"strconv"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type ActivityFilter struct {
	Days  int    `json:"days"`
	Kind  string `json:"kind"`
	State string `json:"state"`
	Page  int    `json:"page"`
	Size  int    `json:"page_size"`
}

func ParseActivityFilter(q url.Values) (f ActivityFilter, err error) {
	f = ActivityFilter{Days: 7, Kind: "all", State: "all", Page: 1, Size: 20}
	for k, v := range q {
		if len(v) != 1 || v[0] == "" {
			return f, identity.ErrInvalid
		}
		switch k {
		case "days":
			if v[0] != "7" && v[0] != "30" {
				return f, identity.ErrInvalid
			}
			f.Days, _ = strconv.Atoi(v[0])
		case "kind":
			switch v[0] {
			case "all", "assignment", "submission", "publication", "grading", "indexing":
				f.Kind = v[0]
			default:
				return f, identity.ErrInvalid
			}
		case "state":
			switch v[0] {
			case "all", "succeeded", "failed", "unknown", "running":
				f.State = v[0]
			default:
				return f, identity.ErrInvalid
			}
		case "page", "page_size":
			n, e := strconv.Atoi(v[0])
			if e != nil || strconv.Itoa(n) != v[0] || n < 1 || k == "page" && n > 10000 || k == "page_size" && n > 50 {
				return f, identity.ErrInvalid
			}
			if k == "page" {
				f.Page = n
			} else {
				f.Size = n
			}
		default:
			return f, identity.ErrInvalid
		}
	}
	return f, nil
}

type ActivityItem struct {
	Kind     string `json:"kind"`
	ID       string `json:"object_id"`
	Title    string `json:"title"`
	At       string `json:"at"`
	State    string `json:"state"`
	Input    *int64 `json:"input_tokens"`
	Output   *int64 `json:"output_tokens"`
	Duration *int64 `json:"duration_ms"`
}
type ActivityCounts struct {
	Assignments  int64 `json:"assignments"`
	Submissions  int64 `json:"submissions"`
	Publications int64 `json:"publications"`
	Attempts     int64 `json:"attempts"`
	Succeeded    int64 `json:"succeeded"`
	Failed       int64 `json:"failed"`
	Unknown      int64 `json:"unknown"`
	Running      int64 `json:"running"`
	Ended        int64 `json:"ended"`
	Input        int64 `json:"input_tokens"`
	Output       int64 `json:"output_tokens"`
	MissingUsage int64 `json:"missing_usage"`
}
type TeachingActivity struct {
	Version             int            `json:"version"`
	Class               string         `json:"class_id"`
	AsOf                string         `json:"as_of"`
	From                string         `json:"from"`
	Filters             ActivityFilter `json:"filters"`
	Counts              ActivityCounts `json:"counts"`
	UndatedReviews      int64          `json:"undated_reviews"`
	UndatedPublications int64          `json:"undated_publications"`
	Total               int64          `json:"total"`
	Items               []ActivityItem `json:"items"`
}

// Each UNION arm applies the trusted owner and class BEFORE aggregation. Model
// attempts use the immutable owning task's creation cohort; timestamps of sends
// were not retained historically. No private assistant tables or global ledger.
const activityRows = `WITH own AS (
 SELECT id,title,created_at FROM assignments WHERE class_id=? AND teacher_id=?
), events AS (
 SELECT 'assignment' kind,a.id object_id,a.title,a.created_at at,'succeeded' state,NULL input_tokens,NULL output_tokens,CAST(a.id AS CHAR) ordering FROM own a
 UNION ALL SELECT 'submission',s.id,a.title,s.created_at,'succeeded',NULL,NULL,CAST(s.id AS CHAR) FROM submissions s JOIN own a ON a.id=s.assignment_id
 UNION ALL SELECT 'publication',s.id,a.title,h.published_at,'succeeded',NULL,NULL,CAST(s.id AS CHAR) FROM classroom_publication_heads h JOIN submission_publications pub ON pub.submission_id=h.submission_id AND pub.version=h.version JOIN submissions s ON s.id=h.submission_id JOIN own a ON a.id=s.assignment_id
 UNION ALL SELECT 'grading',s.id,a.title,t.created_at,
 CASE WHEN j.grade_result IS NOT NULL THEN 'succeeded' WHEN p.state IN ('failed','rejected') THEN 'failed' WHEN t.status IN ('pending','running') THEN 'running' ELSE 'unknown' END,
 COALESCE(p.input_tokens,CASE WHEN JSON_TYPE(JSON_EXTRACT(v.report,'$.usage.input_tokens'))='INTEGER' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.report,'$.usage.input_tokens')) AS UNSIGNED) END),
 COALESCE(p.output_tokens,CASE WHEN JSON_TYPE(JSON_EXTRACT(v.report,'$.usage.output_tokens'))='INTEGER' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.report,'$.usage.output_tokens')) AS UNSIGNED) END),j.attempt_id
 FROM assignment_grading_jobs j JOIN tasks t ON t.id=j.task_id JOIN submissions s ON s.id=j.submission_id JOIN own a ON a.id=j.assignment_id
 LEFT JOIN personal_model_attempts p ON p.user_id=? AND p.attempt_id=j.attempt_id AND p.operation='grading'
 LEFT JOIN assignment_visual_reports v ON v.task_id=j.task_id WHERE j.dispatch_epoch IS NOT NULL
 UNION ALL SELECT 'indexing',j.id,'资料索引',j.created_at,
 CASE WHEN e.state='settled' THEN 'succeeded' WHEN j.failure_reason IN ('billing_unconfirmed','model_timeout','worker_interrupted') OR p.state='unknown' THEN 'unknown' WHEN e.state='failed' THEN 'failed' WHEN j.state IN ('queued','running') THEN 'running' ELSE 'unknown' END,p.input_tokens,p.output_tokens,HEX(e.attempt_id)
 FROM semantic_embedding_attempts e JOIN semantic_index_jobs j ON j.id=e.job_id AND j.class_id=e.class_id
 LEFT JOIN personal_model_attempts p ON p.user_id=j.created_by AND p.attempt_id=LOWER(HEX(e.attempt_id)) AND p.operation='embedding-document'
 WHERE j.class_id=? AND j.created_by=? AND e.state<>'planned'
), windowed AS (SELECT * FROM events WHERE at>=? AND at<?) `

func (s Store) TeachingActivity(ctx context.Context, p identity.Principal, f ActivityFilter) (out TeachingActivity, err error) {
	if p.Role != "teacher" {
		return out, identity.ErrForbidden
	}
	out = TeachingActivity{Version: 1, Class: p.ClassID, Filters: f, Items: []ActivityItem{}}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return
	}
	defer tx.Rollback()
	if err = journeyAccess(ctx, tx, p); err != nil {
		return
	}
	var now time.Time
	if err = tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(3)").Scan(&now); err != nil {
		return
	}
	from := now.Add(-time.Duration(f.Days) * 24 * time.Hour)
	out.AsOf = now.UTC().Format(time.RFC3339Nano)
	out.From = from.UTC().Format(time.RFC3339Nano)
	args := []any{p.ClassID, p.UserID, p.UserID, p.ClassID, p.UserID, from, now}
	c := &out.Counts
	err = tx.QueryRowContext(ctx, activityRows+`SELECT
 COALESCE(SUM(kind='assignment'),0),COALESCE(SUM(kind='submission'),0),COALESCE(SUM(kind='publication'),0),
 COALESCE(SUM(kind IN ('grading','indexing')),0),
 COALESCE(SUM(kind IN ('grading','indexing') AND state='succeeded'),0),COALESCE(SUM(kind IN ('grading','indexing') AND state='failed'),0),
 COALESCE(SUM(kind IN ('grading','indexing') AND state='unknown'),0),COALESCE(SUM(kind IN ('grading','indexing') AND state='running'),0),
 COALESCE(SUM(input_tokens),0),COALESCE(SUM(output_tokens),0),COALESCE(SUM(kind IN ('grading','indexing') AND (input_tokens IS NULL OR output_tokens IS NULL)),0) FROM windowed`, args...).Scan(&c.Assignments, &c.Submissions, &c.Publications, &c.Attempts, &c.Succeeded, &c.Failed, &c.Unknown, &c.Running, &c.Input, &c.Output, &c.MissingUsage)
	if err != nil {
		return
	}
	c.Ended = c.Succeeded + c.Failed + c.Unknown
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM submission_reviews r JOIN submissions s ON s.id=r.submission_id JOIN assignments a ON a.id=s.assignment_id WHERE a.class_id=? AND a.teacher_id=?`, p.ClassID, p.UserID).Scan(&out.UndatedReviews)
	if err != nil {
		return
	}
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM classroom_publication_heads h JOIN submission_publications pub ON pub.submission_id=h.submission_id AND pub.version=h.version JOIN submissions s ON s.id=h.submission_id JOIN assignments a ON a.id=s.assignment_id WHERE a.class_id=? AND a.teacher_id=? AND h.published_at IS NULL`, p.ClassID, p.UserID).Scan(&out.UndatedPublications)
	if err != nil {
		return
	}
	filter := " WHERE (?='all' OR kind=?) AND (?='all' OR state=?)"
	pageArgs := append(append([]any{}, args...), f.Kind, f.Kind, f.State, f.State)
	err = tx.QueryRowContext(ctx, activityRows+"SELECT COUNT(*) FROM windowed"+filter, pageArgs...).Scan(&out.Total)
	if err != nil {
		return
	}
	rows, e := tx.QueryContext(ctx, activityRows+"SELECT kind,CAST(object_id AS CHAR),title,DATE_FORMAT(at,'%Y-%m-%dT%H:%i:%s.%fZ'),state,input_tokens,output_tokens FROM windowed"+filter+" ORDER BY at DESC,kind,object_id DESC,ordering LIMIT ? OFFSET ?", append(pageArgs, f.Size, (f.Page-1)*f.Size)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v ActivityItem
		if err = rows.Scan(&v.Kind, &v.ID, &v.Title, &v.At, &v.State, &v.Input, &v.Output); err != nil {
			return
		}
		out.Items = append(out.Items, v)
	}
	if err = rows.Err(); err != nil {
		return
	}
	if err = rows.Close(); err != nil {
		return
	}
	err = tx.Commit()
	return
}
