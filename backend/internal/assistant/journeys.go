package assistant

import (
	"context"
	"database/sql"
	"net/url"
	"strconv"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type ClassDisplay struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type DisplayContext struct {
	Version int            `json:"version"`
	Current ClassDisplay   `json:"current_class"`
	Name    *string        `json:"display_name"`
	Classes []ClassDisplay `json:"classes"`
}

func journeyAccess(ctx context.Context, tx *sql.Tx, p identity.Principal) error {
	var role string
	err := tx.QueryRowContext(ctx, "SELECT role FROM users WHERE id=? AND "+active, append([]any{p.UserID}, scope(p)[2:]...)...).Scan(&role)
	if err != nil {
		return readError(err)
	}
	if role != p.Role {
		return identity.ErrForbidden
	}
	return nil
}
func (s Store) DisplayContext(ctx context.Context, p identity.Principal) (out DisplayContext, err error) {
	out = DisplayContext{Version: 1, Classes: []ClassDisplay{}}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return
	}
	defer tx.Rollback()
	if err = journeyAccess(ctx, tx, p); err != nil {
		return
	}
	err = tx.QueryRowContext(ctx, "SELECT CAST(id AS CHAR),name FROM classes WHERE id=? AND active", p.ClassID).Scan(&out.Current.ID, &out.Current.Name)
	if err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, `SELECT CAST(c.id AS CHAR),c.name FROM class_memberships m JOIN classes c ON c.id=m.class_id
 WHERE m.user_id=? AND m.active AND c.active AND (?='teacher' OR c.id=?) ORDER BY c.name,c.id LIMIT 201`, p.UserID, p.Role, p.ClassID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var v ClassDisplay
		if err = rows.Scan(&v.ID, &v.Name); err != nil {
			return
		}
		out.Classes = append(out.Classes, v)
	}
	if err = rows.Err(); err != nil {
		return
	}
	if len(out.Classes) > 200 {
		return out, identity.ErrUnavailable
	}
	err = tx.Commit()
	return
}

type ReviewFilter struct {
	Assignment string `json:"assignment_id"`
	State      string `json:"state"`
	From       string `json:"from"`
	To         string `json:"to"`
	Page       int    `json:"page"`
	Size       int    `json:"page_size"`
}

func ParseReviewFilter(q url.Values, progress bool) (v ReviewFilter, err error) {
	v = ReviewFilter{State: "all", Page: 1, Size: 20}
	for k, x := range q {
		if len(x) != 1 || x[0] == "" {
			return v, identity.ErrInvalid
		}
		switch k {
		case "assignment_id":
			if !journeyID(x[0]) {
				return v, identity.ErrInvalid
			}
			v.Assignment = x[0]
		case "state":
			if progress || x[0] != "all" && x[0] != "pending" && x[0] != "saved" {
				return v, identity.ErrInvalid
			}
			v.State = x[0]
		case "from", "to":
			t, e := time.Parse(time.RFC3339, x[0])
			if e != nil || t.Year() < 2000 || t.Year() > 2100 {
				return v, identity.ErrInvalid
			}
			if k == "from" {
				v.From = t.UTC().Format(time.RFC3339Nano)
			} else {
				v.To = t.UTC().Format(time.RFC3339Nano)
			}
		case "page", "page_size":
			n, e := strconv.Atoi(x[0])
			if e != nil || strconv.Itoa(n) != x[0] || n < 1 || k == "page" && n > 10000 || k == "page_size" && n > 50 {
				return v, identity.ErrInvalid
			}
			if k == "page" {
				v.Page = n
			} else {
				v.Size = n
			}
		default:
			return v, identity.ErrInvalid
		}
	}
	if (v.From == "") != (v.To == "") {
		return v, identity.ErrInvalid
	}
	if v.From != "" {
		a, _ := time.Parse(time.RFC3339Nano, v.From)
		b, _ := time.Parse(time.RFC3339Nano, v.To)
		if !a.Before(b) || b.Sub(a) > 366*24*time.Hour {
			return v, identity.ErrInvalid
		}
	}
	return v, nil
}

type ReviewItem struct {
	Submission        string  `json:"submission_id"`
	Assignment        string  `json:"assignment_id"`
	Title             string  `json:"title"`
	SubmissionVersion uint64  `json:"assignment_version"`
	Rubric            uint64  `json:"rubric_version"`
	Publication       uint64  `json:"publication_version"`
	SubmittedAt       string  `json:"submitted_at"`
	PublishedAt       *string `json:"published_at"`
	Criterion         string  `json:"criterion_id"`
	Description       string  `json:"description"`
	Score             int     `json:"score"`
	Maximum           int     `json:"max_score"`
	State             string  `json:"state"`
	CorrectionVersion uint64  `json:"correction_version"`
}
type ProgressItem struct {
	Submission        string  `json:"submission_id"`
	Assignment        string  `json:"assignment_id"`
	Title             string  `json:"title"`
	AssignmentVersion uint64  `json:"assignment_version"`
	Rubric            uint64  `json:"rubric_version"`
	Publication       uint64  `json:"publication_version"`
	SubmittedAt       string  `json:"submitted_at"`
	PublishedAt       *string `json:"published_at"`
	Score             int     `json:"score"`
	Maximum           int     `json:"max_score"`
	Attempt           int     `json:"attempt"`
}
type ReviewPage struct {
	Version int          `json:"version"`
	Class   string       `json:"class_id"`
	AsOf    string       `json:"as_of"`
	Filter  ReviewFilter `json:"filters"`
	Total   int          `json:"total"`
	Items   []ReviewItem `json:"items"`
}
type ProgressPage struct {
	Version int            `json:"version"`
	Class   string         `json:"class_id"`
	AsOf    string         `json:"as_of"`
	Filter  ReviewFilter   `json:"filters"`
	Total   int            `json:"total"`
	Items   []ProgressItem `json:"items"`
}

const journeyPublications = ` FROM submissions s JOIN assignments a ON a.id=s.assignment_id AND a.class_id=s.class_id
 JOIN classroom_publication_heads h ON h.submission_id=s.id
 JOIN submission_publications pub ON pub.submission_id=s.id AND pub.version=h.version
 LEFT JOIN assignment_grading_jobs j ON j.submission_id=s.id`
const journeyItems = ` JOIN JSON_TABLE(pub.publication,'$.review.items[*]' COLUMNS(
 criterion VARCHAR(19) PATH '$.criterion_id' ERROR ON EMPTY ERROR ON ERROR,
 description VARCHAR(300) CHARACTER SET utf8mb4 PATH '$.description' ERROR ON EMPTY ERROR ON ERROR,
 score INT PATH '$.score' ERROR ON EMPTY ERROR ON ERROR,maximum INT PATH '$.max_score' ERROR ON EMPTY ERROR ON ERROR)) i ON TRUE
 LEFT JOIN publication_corrections pc ON pc.submission_id=s.id AND pc.publication_version=h.version AND pc.criterion_id=i.criterion`
const journeyColumns = `CAST(s.id AS CHAR),CAST(a.id AS CHAR),a.title,s.assignment_version,COALESCE(j.rubric_version,1),h.version,
 DATE_FORMAT(s.created_at,'%Y-%m-%dT%H:%i:%s.%fZ'),DATE_FORMAT(h.published_at,'%Y-%m-%dT%H:%i:%s.%fZ')`

func journeyWhere(p identity.Principal, f ReviewFilter, progress bool) (string, []any) {
	q := " WHERE s.student_id=? AND s.class_id=?"
	args := []any{p.UserID, p.ClassID}
	if f.Assignment != "" {
		q += " AND a.id=?"
		args = append(args, f.Assignment)
	}
	if f.From != "" {
		a, _ := time.Parse(time.RFC3339Nano, f.From)
		b, _ := time.Parse(time.RFC3339Nano, f.To)
		q += " AND COALESCE(h.published_at,s.created_at)>=? AND COALESCE(h.published_at,s.created_at)<?"
		args = append(args, a.UTC().Format("2006-01-02 15:04:05.999999"), b.UTC().Format("2006-01-02 15:04:05.999999"))
	}
	if !progress {
		q += " AND i.score<i.maximum"
		if f.State == "pending" {
			q += " AND pc.version IS NULL"
		}
		if f.State == "saved" {
			q += " AND pc.version IS NOT NULL"
		}
	}
	return q, args
}
func (s Store) journeyTx(ctx context.Context, p identity.Principal, f ReviewFilter) (*sql.Tx, string, error) {
	if p.Role != "student" {
		return nil, "", identity.ErrForbidden
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, "", err
	}
	fail := func(e error) (*sql.Tx, string, error) { tx.Rollback(); return nil, "", e }
	if err = journeyAccess(ctx, tx, p); err != nil {
		return fail(err)
	}
	if f.Assignment != "" {
		var id string
		visible, args := assignmentaccess.Scope(p)
		err = tx.QueryRowContext(ctx, "SELECT CAST(a.id AS CHAR) FROM assignments a WHERE "+visible+" AND a.id=?", append(args, f.Assignment)...).Scan(&id)
		if err != nil {
			return fail(readError(err))
		}
	}
	var at string
	err = tx.QueryRowContext(ctx, "SELECT DATE_FORMAT(UTC_TIMESTAMP(3),'%Y-%m-%dT%H:%i:%s.%fZ')").Scan(&at)
	if err != nil {
		return fail(err)
	}
	return tx, at, nil
}
func (s Store) ReviewList(ctx context.Context, p identity.Principal, f ReviewFilter) (out ReviewPage, err error) {
	out = ReviewPage{Version: 1, Class: p.ClassID, Filter: f, Items: []ReviewItem{}}
	tx, at, err := s.journeyTx(ctx, p, f)
	if err != nil {
		return
	}
	defer tx.Rollback()
	out.AsOf = at
	where, args := journeyWhere(p, f, false)
	base := journeyPublications + journeyItems + where
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*)"+base, args...).Scan(&out.Total); err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+journeyColumns+`,i.criterion,i.description,i.score,i.maximum,COALESCE(pc.version,0)`+base+` ORDER BY COALESCE(h.published_at,s.created_at) DESC,s.id DESC,CAST(i.criterion AS UNSIGNED) ASC LIMIT ? OFFSET ?`, append(args, f.Size, (f.Page-1)*f.Size)...)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var v ReviewItem
		var published sql.NullString
		if err = rows.Scan(&v.Submission, &v.Assignment, &v.Title, &v.SubmissionVersion, &v.Rubric, &v.Publication, &v.SubmittedAt, &published, &v.Criterion, &v.Description, &v.Score, &v.Maximum, &v.CorrectionVersion); err != nil {
			return
		}
		if !journeyID(v.Criterion) || v.Score < 0 || v.Maximum > 100000 || v.Score >= v.Maximum {
			return out, identity.ErrUnavailable
		}
		if published.Valid {
			v.PublishedAt = &published.String
		}
		v.State = "pending"
		if v.CorrectionVersion > 0 {
			v.State = "saved"
		}
		out.Items = append(out.Items, v)
	}
	if err = rows.Err(); err != nil {
		return
	}
	err = tx.Commit()
	return
}
func (s Store) ProgressList(ctx context.Context, p identity.Principal, f ReviewFilter) (out ProgressPage, err error) {
	out = ProgressPage{Version: 1, Class: p.ClassID, Filter: f, Items: []ProgressItem{}}
	tx, at, err := s.journeyTx(ctx, p, f)
	if err != nil {
		return
	}
	defer tx.Rollback()
	out.AsOf = at
	where, args := journeyWhere(p, f, true)
	base := journeyPublications + where
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*)"+base, args...).Scan(&out.Total); err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+journeyColumns+`,CAST(JSON_UNQUOTE(JSON_EXTRACT(pub.publication,'$.review.total_score')) AS SIGNED),CAST(JSON_UNQUOTE(JSON_EXTRACT(pub.publication,'$.review.max_total')) AS SIGNED),
 (SELECT COUNT(*) FROM submissions attempt WHERE attempt.student_id=s.student_id AND attempt.class_id=s.class_id AND attempt.assignment_id=s.assignment_id AND attempt.id<=s.id)`+base+` ORDER BY COALESCE(h.published_at,s.created_at) DESC,s.id DESC LIMIT ? OFFSET ?`, append(args, f.Size, (f.Page-1)*f.Size)...)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var v ProgressItem
		var published sql.NullString
		if err = rows.Scan(&v.Submission, &v.Assignment, &v.Title, &v.AssignmentVersion, &v.Rubric, &v.Publication, &v.SubmittedAt, &published, &v.Score, &v.Maximum, &v.Attempt); err != nil {
			return
		}
		if v.Score < 0 || v.Maximum <= 0 || v.Maximum > 100000 || v.Score > v.Maximum {
			return out, identity.ErrUnavailable
		}
		if published.Valid {
			v.PublishedAt = &published.String
		}
		out.Items = append(out.Items, v)
	}
	if err = rows.Err(); err != nil {
		return
	}
	err = tx.Commit()
	return
}

func journeyID(v string) bool {
	n, e := strconv.ParseUint(v, 10, 63)
	return e == nil && n > 0 && strconv.FormatUint(n, 10) == v
}
