package assistant

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type PracticeOrigin struct {
	SubmissionID       string `json:"submission_id"`
	PublicationVersion uint64 `json:"publication_version"`
	CriterionID        string `json:"criterion_id"`
	Available          bool   `json:"available"`
}
type PracticeSubmission struct {
	SubmissionID string `json:"submission_id"`
	Published    bool   `json:"published"`
}
type PracticeProgressStudent struct {
	StudentID   string               `json:"student_id"`
	Name        string               `json:"name"`
	State       string               `json:"state"`
	Sources     []PracticeOrigin     `json:"sources"`
	Submissions []PracticeSubmission `json:"submissions"`
}
type PracticeProgress struct {
	AssignmentID string                    `json:"assignment_id"`
	Students     []PracticeProgressStudent `json:"students"`
}
type PracticeLink struct {
	AssignmentID string `json:"assignment_id"`
	Title        string `json:"title"`
}
type PracticeLinks struct {
	Items []PracticeLink `json:"items"`
}

func (s Store) PracticeAssignment(ctx context.Context, p identity.Principal, id string) (out PracticeProgress, err error) {
	tx, err := practiceTx(ctx, s.DB, p, false, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	args := []any{id, p.ClassID}
	filter := "r.assignment_id=? AND r.class_id=?"
	if p.Role == "student" {
		filter += " AND r.student_id=?"
		args = append(args, p.UserID)
	}
	rows, err := tx.QueryContext(ctx, "SELECT r.student_id,u.username FROM practice_recipients r JOIN users u ON u.id=r.student_id WHERE "+filter+" ORDER BY r.student_id", args...)
	if err != nil {
		return out, err
	}
	out.AssignmentID = id
	indexes := map[string]int{}
	for rows.Next() {
		var student PracticeProgressStudent
		if err = rows.Scan(&student.StudentID, &student.Name); err != nil {
			rows.Close()
			return out, err
		}
		student.Sources = []PracticeOrigin{}
		student.Submissions = []PracticeSubmission{}
		student.State = "pending"
		indexes[student.StudentID] = len(out.Students)
		out.Students = append(out.Students, student)
	}
	if err = rows.Close(); err != nil {
		return out, err
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	if len(out.Students) == 0 {
		return out, identity.ErrNotFound
	}
	rows, err = tx.QueryContext(ctx, `SELECT r.student_id,r.submission_id,r.publication_version,r.criterion_id,pub.version IS NOT NULL
 FROM practice_origins r LEFT JOIN classroom_publication_heads h ON h.submission_id=r.submission_id AND h.version=r.publication_version
 LEFT JOIN submission_publications pub ON pub.submission_id=h.submission_id AND pub.version=h.version
 WHERE `+filter+" ORDER BY r.student_id,r.submission_id,r.criterion_id", args...)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var studentID string
		var src PracticeOrigin
		if err = rows.Scan(&studentID, &src.SubmissionID, &src.PublicationVersion, &src.CriterionID, &src.Available); err != nil {
			rows.Close()
			return out, err
		}
		student := &out.Students[indexes[studentID]]
		student.Sources = append(student.Sources, src)
	}
	if err = rows.Close(); err != nil {
		return out, err
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	rows, err = tx.QueryContext(ctx, `SELECT r.student_id,s.id,pub.version IS NOT NULL
 FROM practice_recipients r JOIN submissions s ON s.assignment_id=r.assignment_id AND s.student_id=r.student_id AND s.class_id=r.class_id
 LEFT JOIN classroom_publication_heads h ON h.submission_id=s.id
 LEFT JOIN submission_publications pub ON pub.submission_id=h.submission_id AND pub.version=h.version
 WHERE `+filter+" ORDER BY r.student_id,s.created_at DESC,s.id DESC", args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var studentID string
		var sub PracticeSubmission
		if err = rows.Scan(&studentID, &sub.SubmissionID, &sub.Published); err != nil {
			return out, err
		}
		student := &out.Students[indexes[studentID]]
		student.Submissions = append(student.Submissions, sub)
		if sub.Published {
			student.State = "published"
		} else if student.State == "pending" {
			student.State = "submitted"
		}
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	return out, tx.Commit()
}

func (s Store) PracticeFrom(ctx context.Context, p identity.Principal, submission string, publication uint64, criterion string) (out PracticeLinks, err error) {
	if p.Role != "student" {
		return out, identity.ErrForbidden
	}
	tx, err := practiceTx(ctx, s.DB, p, false, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	var n int
	err = tx.QueryRowContext(ctx, "SELECT 1"+journeyPublications+journeyItems+" WHERE s.class_id=? AND s.student_id=? AND s.id=? AND h.version=? AND i.criterion=? AND i.score<i.maximum", p.ClassID, p.UserID, submission, publication, criterion).Scan(&n)
	if err != nil {
		return out, readError(err)
	}
	rows, err := tx.QueryContext(ctx, `SELECT a.id,a.title FROM practice_origins o JOIN assignments a ON a.class_id=o.class_id AND a.id=o.assignment_id
 WHERE o.class_id=? AND o.student_id=? AND o.submission_id=? AND o.publication_version=? AND o.criterion_id=? ORDER BY a.id DESC`, p.ClassID, p.UserID, submission, publication, criterion)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	out.Items = []PracticeLink{}
	for rows.Next() {
		var item PracticeLink
		if err = rows.Scan(&item.AssignmentID, &item.Title); err != nil {
			return out, err
		}
		out.Items = append(out.Items, item)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	return out, tx.Commit()
}
