package mysqlstore

import (
	"bytes"
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

//go:embed grade_review.sql
var gradeReviewDDL string

//go:embed classroom_publications.sql
var classroomPublicationsDDL string

func (s *Store) InstallGradeReview(ctx context.Context) error {
	for _, statement := range strings.Split(gradeReviewDDL+";"+classroomPublicationsDDL, ";") {
		if strings.TrimSpace(statement) != "" {
			if _, err := s.DB.ExecContext(ctx, statement); err != nil {
				return err
			}
		}
	}
	return s.CheckGradeReview(ctx)
}

func (s *Store) CheckGradeReview(ctx context.Context) error {
	rows, err := s.DB.QueryContext(ctx, `SELECT d.version,d.teacher_id,d.review,p.version,p.teacher_id,p.publication,
	 c.criterion_id,c.version,c.body,r.request_key,r.digest,r.receipt,h.published_at
 FROM submission_reviews d JOIN submission_publications p USING(submission_id)
 JOIN classroom_publication_heads h ON h.submission_id=p.submission_id AND h.version=p.version
 JOIN publication_corrections c ON c.submission_id=p.submission_id AND c.publication_version=p.version
 JOIN correction_receipts r ON r.submission_id=c.submission_id
 AND r.publication_version=c.publication_version AND r.criterion_id=c.criterion_id LIMIT 0`)
	if err != nil {
		return err
	}
	return rows.Close()
}

type gradeSubject struct {
	AssignmentID, ClassID, TeacherID, Answer, Question string
	AssignmentVersion, RubricVersion                   uint64
}

func loadGradeSubject(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, write bool) (gradeSubject, error) {
	var v gradeSubject
	if !assignments.ValidID(id) {
		return v, identity.ErrInvalid
	}
	q := `SELECT s.assignment_id,s.class_id,a.teacher_id,s.answer,a.description,s.assignment_version,COALESCE(j.rubric_version,1)
 FROM submissions s JOIN assignments a ON a.id=s.assignment_id AND a.class_id=s.class_id AND a.version=s.assignment_version
 LEFT JOIN assignment_grading_jobs j ON j.submission_id=s.id AND j.assignment_id=s.assignment_id AND j.class_id=s.class_id AND j.student_id=s.student_id AND j.assignment_version=s.assignment_version
 WHERE s.id=? AND s.class_id=?`
	args := []any{id, p.ClassID}
	if p.Role == "student" {
		q += " AND s.student_id=?"
		args = append(args, p.UserID)
	}
	if write {
		q += " FOR UPDATE"
	}
	err := tx.QueryRowContext(ctx, q, args...).Scan(&v.AssignmentID, &v.ClassID, &v.TeacherID, &v.Answer, &v.Question, &v.AssignmentVersion, &v.RubricVersion)
	if err != nil {
		return v, materialError(ctx, err)
	}
	if write && p.Role == "teacher" && p.UserID != v.TeacherID {
		return v, identity.ErrForbidden
	}
	return v, nil
}

func reviewRubric(ctx context.Context, tx *sql.Tx, subject gradeSubject) ([]teachingskills.Criterion, error) {
	var raw []byte
	err := tx.QueryRowContext(ctx, `SELECT criteria FROM assignment_rubrics
 WHERE assignment_id=? AND class_id=? AND assignment_version=? AND rubric_version=?`,
		subject.AssignmentID, subject.ClassID, subject.AssignmentVersion, subject.RubricVersion).Scan(&raw)
	if err != nil {
		return nil, materialError(ctx, err)
	}
	var criteria []teachingskills.Criterion
	if strictjson.Decode(raw, &criteria) != nil ||
		!(assignmentgrading.RubricInput{AssignmentVersion: subject.AssignmentVersion, Criteria: criteria}).Valid() {
		return nil, identity.ErrUnavailable
	}
	return criteria, nil
}

func readReview(ctx context.Context, tx *sql.Tx, id string) (*gradereview.Review, error) {
	var raw []byte
	var version uint64
	err := tx.QueryRowContext(ctx, "SELECT version,review FROM submission_reviews WHERE submission_id=?", id).Scan(&version, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, materialError(ctx, err)
	}
	var review gradereview.Review
	if json.Unmarshal(raw, &review) != nil || review.Version != version || len(review.Items) == 0 {
		return nil, identity.ErrUnavailable
	}
	return &review, nil
}

func readPublication(ctx context.Context, tx *sql.Tx, id string, version uint64) (*gradereview.Publication, error) {
	q := "SELECT version,publication FROM submission_publications WHERE submission_id=?"
	args := []any{id}
	if version == 0 {
		q += " AND version=(SELECT h.version FROM classroom_publication_heads h WHERE h.submission_id=?)"
		args = append(args, id)
	} else {
		q += " AND version=?"
		args = append(args, version)
	}
	var raw []byte
	var actual uint64
	err := tx.QueryRowContext(ctx, q, args...).Scan(&actual, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, materialError(ctx, err)
	}
	var out gradereview.Publication
	if json.Unmarshal(raw, &out) != nil || out.Review.Version != actual || len(out.Review.Items) == 0 {
		return nil, identity.ErrUnavailable
	}
	return &out, nil
}

func (s *Store) GetSubmissionGrade(ctx context.Context, p identity.Principal, id string) (out gradereview.View, err error) {
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		return readGradeView(ctx, tx, p, id, &out)
	})
	return
}

func readGradeView(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, out *gradereview.View) error {
	subject, err := loadGradeSubject(ctx, tx, p, id, false)
	if err != nil {
		return err
	}
	out.SubmissionID = id
	out.Published, err = readPublication(ctx, tx, id, 0)
	if err != nil {
		return err
	}
	if p.Role == "student" {
		if out.Published == nil {
			return identity.ErrNotFound
		}
		return nil
	}
	out.Version = 1
	out.Draft, err = readReview(ctx, tx, id)
	if err != nil {
		return err
	}
	if out.Draft != nil {
		out.Version = out.Draft.Version
	}
	out.Standards, err = reviewRubric(ctx, tx, subject)
	if errors.Is(err, identity.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	var raw []byte
	err = tx.QueryRowContext(ctx, `SELECT grade_result FROM assignment_grading_jobs
 WHERE submission_id=? AND assignment_id=? AND class_id=? AND assignment_version=? AND rubric_version=? AND grade_result IS NOT NULL`,
		id, subject.AssignmentID, subject.ClassID, subject.AssignmentVersion, subject.RubricVersion).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return materialError(ctx, err)
	}
	suggestion, err := teachingskills.DecodeGradeResult(raw)
	if err != nil || !teachingskills.ValidGradeResult(suggestion, teachingskills.GradeVersion{
		SubmissionID: id, SubmissionVersion: 1, RubricVersion: subject.RubricVersion}, out.Standards) {
		return identity.ErrUnavailable
	}
	out.Suggestion = &suggestion
	return nil
}

func (s *Store) SaveSubmissionReview(ctx context.Context, p identity.Principal, id string, input gradereview.ReviewInput) (out gradereview.Review, err error) {
	if err = assignments.Action(p, "teacher"); err != nil {
		return
	}
	err = s.assignmentTxIsolation(ctx, p, true, sql.LevelReadCommitted, func(ctx context.Context, tx *sql.Tx) error {
		subject, err := loadGradeSubject(ctx, tx, p, id, true)
		if err != nil {
			return err
		}
		criteria, err := reviewRubric(ctx, tx, subject)
		if errors.Is(err, identity.ErrNotFound) {
			return identity.ErrConflict
		}
		if err != nil {
			return err
		}
		current, err := readReview(ctx, tx, id)
		if err != nil {
			return err
		}
		version := uint64(1)
		if current != nil {
			version = current.Version
		}
		out, err = gradereview.BuildReview(input, criteria, version)
		if err != nil {
			return err
		}
		raw, err := json.Marshal(out)
		if err != nil {
			return identity.ErrUnavailable
		}
		if current == nil {
			_, err = tx.ExecContext(ctx, "INSERT INTO submission_reviews(submission_id,version,teacher_id,review) VALUES(?,?,?,?)",
				id, out.Version, p.UserID, raw)
		} else {
			_, err = tx.ExecContext(ctx, "UPDATE submission_reviews SET version=?,teacher_id=?,review=? WHERE submission_id=?",
				out.Version, p.UserID, raw, id)
		}
		if err != nil {
			return materialError(ctx, err)
		}
		return s.assignmentHook(ctx, "grade-review", 1)
	})
	return
}

func (s *Store) PublishSubmissionGrade(ctx context.Context, p identity.Principal, id string, version uint64) (out gradereview.Publication, err error) {
	if err = assignments.Action(p, "teacher"); err != nil {
		return
	}
	err = s.assignmentTxIsolation(ctx, p, true, sql.LevelReadCommitted, func(ctx context.Context, tx *sql.Tx) error {
		subject, err := loadGradeSubject(ctx, tx, p, id, true)
		if err != nil {
			return err
		}
		current, err := readReview(ctx, tx, id)
		if err != nil {
			return err
		}
		if current == nil || current.Version != version {
			return identity.ErrConflict
		}
		existing, err := readPublication(ctx, tx, id, version)
		if err != nil {
			return err
		}
		if existing != nil {
			out = *existing
			return nil
		}
		out = gradereview.Publication{Review: *current, Answer: subject.Answer}
		raw, err := json.Marshal(out)
		if err != nil {
			return identity.ErrUnavailable
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO submission_publications(submission_id,version,teacher_id,publication) VALUES(?,?,?,?)",
			id, version, p.UserID, raw)
		if err != nil {
			return materialError(ctx, err)
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(?,?,UTC_TIMESTAMP(3))
 ON DUPLICATE KEY UPDATE version=VALUES(version),published_at=VALUES(published_at)`, id, version)
		if err != nil {
			return materialError(ctx, err)
		}
		return s.assignmentHook(ctx, "grade-publication", 1)
	})
	return
}

func publishedMistake(ctx context.Context, tx *sql.Tx, id string, publication uint64, criterion string) (*gradereview.Publication, gradereview.Item, error) {
	if publication < 2 || !assignments.ValidID(criterion) {
		return nil, gradereview.Item{}, identity.ErrInvalid
	}
	pub, err := readPublication(ctx, tx, id, publication)
	if err != nil {
		return nil, gradereview.Item{}, err
	}
	if pub == nil {
		return nil, gradereview.Item{}, identity.ErrNotFound
	}
	for _, item := range pub.Review.Items {
		if item.CriterionID == criterion && item.Score < item.MaxScore {
			return pub, item, nil
		}
	}
	return nil, gradereview.Item{}, identity.ErrNotFound
}

func (s *Store) PublishedSkillFeedback(ctx context.Context, p identity.Principal, id string, publication uint64, criterion string) (out teachingskills.Feedback, err error) {
	if err = assignments.Action(p, "student"); err != nil {
		return
	}
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		subject, err := loadGradeSubject(ctx, tx, p, id, false)
		if err != nil {
			return err
		}
		pub, item, err := publishedMistake(ctx, tx, id, publication, criterion)
		if err != nil {
			return err
		}
		out = teachingskills.Feedback{
			Resource:  identity.Resource{Exists: true, ClassID: subject.ClassID, OwnerUserID: p.UserID},
			Published: true,
			Question:  subject.Question,
			Answer:    pub.Answer,
			Comment:   pub.Review.Reason + "\n评分项：" + item.Description,
		}
		return nil
	})
	return
}

func loadCorrection(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, publication uint64, criterion string, write bool) (out gradereview.CorrectionView, err error) {
	if _, err = loadGradeSubject(ctx, tx, p, id, write); err != nil {
		return out, err
	}
	pub, item, err := publishedMistake(ctx, tx, id, publication, criterion)
	if err != nil {
		return out, err
	}
	out.Item = item
	out.PublicationVersion, out.Answer, out.Feedback = publication, pub.Answer, pub.Review.Reason
	var correction gradereview.Correction
	err = tx.QueryRowContext(ctx, `SELECT version,body FROM publication_corrections
 WHERE submission_id=? AND publication_version=? AND criterion_id=?`, id, publication, criterion).
		Scan(&correction.Version, &correction.Body)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, materialError(ctx, err)
	}
	correction.Status = "submitted"
	out.Correction = &correction
	return out, nil
}

func (s *Store) GetPublicationCorrection(ctx context.Context, p identity.Principal, id string, publication uint64, criterion string) (out gradereview.CorrectionView, err error) {
	if err = assignments.Action(p, "student"); err != nil {
		return
	}
	err = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		var err error
		out, err = loadCorrection(ctx, tx, p, id, publication, criterion, false)
		return err
	})
	return
}

func (s *Store) SavePublicationCorrection(ctx context.Context, p identity.Principal, id string, publication uint64, criterion, key string, input gradereview.CorrectionInput) (out gradereview.Correction, err error) {
	if err = assignments.Action(p, "student"); err != nil {
		return
	}
	if !assignments.ValidKey(key) || !gradereview.ValidCorrection(input.Body) {
		return out, identity.ErrInvalid
	}
	err = s.assignmentTxIsolation(ctx, p, true, sql.LevelReadCommitted, func(ctx context.Context, tx *sql.Tx) error {
		current, err := loadCorrection(ctx, tx, p, id, publication, criterion, true)
		if err != nil {
			return err
		}
		var priorDigest, previous []byte
		digest := input.Digest()
		err = tx.QueryRowContext(ctx, `SELECT digest,receipt FROM correction_receipts
 WHERE submission_id=? AND publication_version=? AND criterion_id=? AND request_key=?`,
			id, publication, criterion, []byte(key)).Scan(&priorDigest, &previous)
		if err == nil {
			if !bytes.Equal(priorDigest, digest[:]) {
				return assignments.ErrIdempotencyConflict
			}
			if json.Unmarshal(previous, &out) != nil || out.Version < 1 || out.Status != "submitted" {
				return identity.ErrUnavailable
			}
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return materialError(ctx, err)
		}
		version := uint64(0)
		if current.Correction != nil {
			version = current.Correction.Version
		}
		if input.ExpectedVersion != version || version == ^uint64(0) {
			return identity.ErrConflict
		}
		out = gradereview.Correction{Version: version + 1, Status: "submitted", Body: input.Body}
		if current.Correction == nil {
			_, err = tx.ExecContext(ctx, `INSERT INTO publication_corrections
 (submission_id,publication_version,criterion_id,version,body) VALUES(?,?,?,?,?)`,
				id, publication, criterion, out.Version, out.Body)
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE publication_corrections SET version=?,body=?
 WHERE submission_id=? AND publication_version=? AND criterion_id=?`, out.Version, out.Body, id, publication, criterion)
		}
		if err != nil {
			return materialError(ctx, err)
		}
		if err = s.assignmentHook(ctx, "grade-correction", 1); err != nil {
			return err
		}
		raw, err := json.Marshal(out)
		if err != nil {
			return identity.ErrUnavailable
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO correction_receipts
 (submission_id,publication_version,criterion_id,request_key,digest,receipt)
 VALUES(?,?,?,?,?,JSON_SET(CONVERT(? USING utf8mb4),'$.saved_at',DATE_FORMAT(UTC_TIMESTAMP(3),'%Y-%m-%dT%H:%i:%s.%fZ')))`,
			id, publication, criterion, []byte(key), digest[:], raw)
		return materialError(ctx, err)
	})
	return
}
