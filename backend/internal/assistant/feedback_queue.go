package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type FeedbackItem struct {
	ID          string `json:"id"`
	Assignment  string `json:"assignment_id"`
	Title       string `json:"title"`
	Student     string `json:"student_id"`
	State       string `json:"state"`
	TaskState   string `json:"task_state"`
	Publication int    `json:"publication_version"`
	Unread      bool   `json:"unread"`
	Corrections int    `json:"corrections"`
	CanReview   bool   `json:"can_review"`
}
type FeedbackQueue struct {
	Items  []FeedbackItem `json:"items"`
	Counts map[string]int `json:"counts"`
	Next   string         `json:"next"`
}

// Latest publications are the source of truth. No asynchronous copy can hide a correction or resurrect a removed publication.
func (s Store) FeedbackQueue(ctx context.Context, p identity.Principal) (FeedbackQueue, error) {
	out := FeedbackQueue{Items: []FeedbackItem{}, Counts: map[string]int{"review": 0, "publish": 0, "failed": 0, "unread": 0, "corrections": 0}}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	var role string
	err = tx.QueryRowContext(ctx, "SELECT role FROM users WHERE id=? AND "+active, append([]any{p.UserID}, scope(p)[2:]...)...).Scan(&role)
	if err != nil {
		return out, readError(err)
	}
	if role != p.Role {
		return out, identity.ErrForbidden
	}
	rows, err := tx.QueryContext(ctx, `SELECT s.id,a.id,a.title,s.student_id,t.status,COALESCE(r.version,0),COALESCE(pub.version,0),COALESCE(rd.publication_version,0),COALESCE(pub.publication,JSON_OBJECT()),a.teacher_id,
 (SELECT COALESCE(JSON_ARRAYAGG(CAST(pc.criterion_id AS CHAR)),JSON_ARRAY()) FROM publication_corrections pc WHERE pc.submission_id=s.id AND pc.publication_version=pub.version)
 FROM submissions s JOIN assignments a ON a.id=s.assignment_id AND a.class_id=s.class_id JOIN tasks t ON t.submission_id=s.id
 LEFT JOIN submission_reviews r ON r.submission_id=s.id
 LEFT JOIN submission_publications pub ON pub.submission_id=s.id AND EXISTS(SELECT 1 FROM classroom_publication_heads head WHERE head.submission_id=s.id AND head.version=pub.version)
 LEFT JOIN assistant_feedback_reads rd ON rd.submission_id=s.id AND rd.user_id=? AND rd.class_id=?
 WHERE s.class_id=? AND (?='teacher' OR s.student_id=?) AND `+active+` ORDER BY s.id DESC`, append([]any{p.UserID, p.ClassID, p.ClassID, p.Role, p.UserID}, scope(p)[2:]...)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var item FeedbackItem
		var draft, read int
		var pub, corrected []byte
		var teacher string
		if err = rows.Scan(&item.ID, &item.Assignment, &item.Title, &item.Student, &item.TaskState, &draft, &item.Publication, &read, &pub, &teacher, &corrected); err != nil {
			return out, err
		}
		item.CanReview = p.Role == "teacher" && teacher == p.UserID
		item.State = "processing"
		if item.Publication > 0 {
			item.State = "published"
		} else if item.TaskState == "failed" || item.TaskState == "cancelled" {
			item.State = "failed"
		} else if item.TaskState == "succeeded" {
			item.State = "review"
		}
		if draft > item.Publication {
			item.State = "publish"
		}
		if p.Role == "student" {
			// Never reveal unpublished draft state or version to students.
			if item.Publication > 0 {
				item.State = "published"
			} else {
				item.State = "processing"
				if item.TaskState == "succeeded" {
					item.State = "review"
				} else if item.TaskState == "failed" || item.TaskState == "cancelled" {
					item.State = "failed"
				}
			}
			item.Unread = item.Publication > read
			var data struct {
				Review struct {
					Items []struct {
						ID    string `json:"criterion_id"`
						Score int    `json:"score"`
						Max   int    `json:"max_score"`
					} `json:"items"`
				} `json:"review"`
			}
			var done []string
			if err = json.Unmarshal(pub, &data); err != nil {
				return out, err
			}
			if err = json.Unmarshal(corrected, &done); err != nil {
				return out, err
			}
			for _, v := range data.Review.Items {
				if v.Score >= v.Max {
					continue
				}
				found := false
				for _, id := range done {
					if id == v.ID {
						found = true
					}
				}
				if !found {
					item.Corrections++
				}
			}
			if item.Unread {
				out.Counts["unread"]++
			}
			if item.Corrections > 0 {
				out.Counts["corrections"]++
			}
		} else if item.CanReview {
			if _, ok := out.Counts[item.State]; ok {
				out.Counts[item.State]++
			}
		}
		out.Items = append(out.Items, item)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	if err = rows.Close(); err != nil {
		return out, err
	}
	return out, tx.Commit()
}
func (s Store) MarkFeedbackRead(ctx context.Context, p identity.Principal, id string, version int) error {
	if p.Role != "student" {
		return identity.ErrForbidden
	}
	result, err := s.DB.ExecContext(ctx, `INSERT INTO assistant_feedback_reads(user_id,class_id,submission_id,publication_version)
 SELECT ?,?,s.id,pub.version FROM submissions s JOIN submission_publications pub ON pub.submission_id=s.id
 WHERE s.id=? AND s.student_id=? AND s.class_id=? AND pub.version=? AND `+active+`
 ON DUPLICATE KEY UPDATE publication_version=GREATEST(publication_version,VALUES(publication_version))`, append([]any{p.UserID, p.ClassID, id, p.UserID, p.ClassID, version}, scope(p)[2:]...)...)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		var found int
		err = s.DB.QueryRowContext(ctx, `SELECT 1 FROM assistant_feedback_reads r JOIN submissions x ON x.id=r.submission_id JOIN submission_publications pub ON pub.submission_id=x.id AND pub.version=? WHERE r.user_id=? AND r.class_id=? AND r.submission_id=? AND x.student_id=? AND x.class_id=? AND `+active, append([]any{version, p.UserID, p.ClassID, id, p.UserID, p.ClassID}, scope(p)[2:]...)...).Scan(&found)
		return readError(err)
	}
	return nil
}
