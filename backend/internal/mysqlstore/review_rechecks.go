package mysqlstore

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

type Recheck struct {
	ID                string  `json:"id"`
	Submission        string  `json:"submission_id"`
	Publication       uint64  `json:"publication_version"`
	Criterion         string  `json:"criterion_id"`
	Question          string  `json:"question"`
	Answer            string  `json:"answer"`
	Reference         *string `json:"reference,omitempty"`
	Rule              *string `json:"rule,omitempty"`
	Evidence          string  `json:"evidence"`
	Feedback          string  `json:"feedback"`
	NextStep          string  `json:"next_step"`
	State             string  `json:"state"`
	Result            string  `json:"result"`
	Version           int     `json:"version"`
	SourceCurrent     bool    `json:"source_current"`
	HiddenReference   string  `json:"-"`
	HiddenRule        string  `json:"-"`
	GenerationAttempt string  `json:"-"`
	AssessmentAttempt string  `json:"-"`
	AnswerRequest     string  `json:"-"`
	AnswerVersion     int     `json:"-"`
}
type RecheckQuestion struct {
	Question  string `json:"question"`
	Reference string `json:"reference"`
	Rule      string `json:"rule"`
}
type RecheckAssessment struct {
	Result   string `json:"result"`
	Evidence string `json:"evidence"`
	Feedback string `json:"feedback"`
	NextStep string `json:"next_step"`
}
type RecheckSubmit struct {
	Expected int    `json:"expected_version"`
	Request  string `json:"request_id"`
	Answer   string `json:"answer"`
}

func (q RecheckQuestion) Valid() bool {
	return materials.Text(q.Question, 1, 2000) && materials.Text(q.Reference, 1, 2000) && materials.Text(q.Rule, 1, 2000)
}
func (a RecheckAssessment) Valid(answer string) bool {
	if !materials.Text(a.Feedback, 1, 2000) || !materials.Text(a.NextStep, 1, 2000) || len([]rune(a.Evidence)) > 2000 {
		return false
	}
	if a.Result == "uncertain" {
		return a.Evidence == "" || strings.Contains(answer, a.Evidence)
	}
	return (a.Result == "passed" || a.Result == "needs_practice") && strings.TrimSpace(a.Evidence) != "" && strings.Contains(answer, a.Evidence)
}
func recheckAttempt() (string, error) {
	var v [16]byte
	_, e := rand.Read(v[:])
	return hex.EncodeToString(v[:]), e
}
func (s *Store) recheckTx(ctx context.Context, p identity.Principal, write bool, fn func(context.Context, *sql.Tx) error) error {
	if p.Role != "student" {
		return identity.ErrForbidden
	}
	return s.assignmentTx(ctx, p, write, fn)
}
func recheckSourceCurrent(ctx context.Context, tx *sql.Tx, p identity.Principal, submission string, publication uint64) (bool, error) {
	var current uint64
	e := tx.QueryRowContext(ctx, `SELECT h.version FROM submissions s
 JOIN classroom_publication_heads h ON h.submission_id=s.id
 JOIN submission_publications pub ON pub.submission_id=s.id AND pub.version=h.version
 WHERE s.id=? AND s.student_id=? AND s.class_id=? FOR SHARE`, submission, p.UserID, p.ClassID).Scan(&current)
	if errors.Is(e, sql.ErrNoRows) {
		return false, nil
	}
	return current == publication, e
}

// CheckMistakeHelp authorizes a help request against the current published version.
func (s *Store) CheckMistakeHelp(ctx context.Context, p identity.Principal, submission string, publication uint64, criterion string) error {
	return s.recheckTx(ctx, p, false, func(c context.Context, tx *sql.Tx) error {
		_, err := recheckFeedback(c, tx, p, submission, publication, criterion)
		return err
	})
}

func recheckFeedback(ctx context.Context, tx *sql.Tx, p identity.Principal, submission string, publication uint64, criterion string) (sources []string, err error) {
	subject, e := loadGradeSubject(ctx, tx, p, submission, false)
	if e != nil {
		return nil, e
	}
	current, e := recheckSourceCurrent(ctx, tx, p, submission, publication)
	if e != nil {
		return nil, e
	}
	if !current {
		return nil, identity.ErrConflict
	}
	pub, item, e := publishedMistake(ctx, tx, submission, publication, criterion)
	if e != nil {
		return nil, e
	}
	clip := func(v string) string {
		r := []rune(v)
		if len(r) > 2000 {
			r = r[:2000]
		}
		return string(r)
	}
	raw, e := json.Marshal(map[string]string{"original_question": clip(subject.Question), "original_answer": clip(pub.Answer), "teacher_feedback": clip(pub.Review.Reason), "criterion": item.Description})
	return []string{string(raw)}, e
}
func readRecheck(ctx context.Context, tx *sql.Tx, p identity.Principal, id string) (v Recheck, err error) {
	var expired bool
	err = tx.QueryRowContext(ctx, `SELECT id,submission_id,publication_version,criterion_id,question,reference_answer,review_rule,student_answer,evidence,feedback,next_step,state,result,version,generation_attempt,COALESCE(assessment_attempt,''),COALESCE(answer_request,''),COALESCE(answer_version,0),deadline_at<=UTC_TIMESTAMP(3) FROM student_review_rechecks WHERE id=? AND user_id=? AND class_id=? FOR UPDATE`, id, p.UserID, p.ClassID).Scan(&v.ID, &v.Submission, &v.Publication, &v.Criterion, &v.Question, &v.HiddenReference, &v.HiddenRule, &v.Answer, &v.Evidence, &v.Feedback, &v.NextStep, &v.State, &v.Result, &v.Version, &v.GenerationAttempt, &v.AssessmentAttempt, &v.AnswerRequest, &v.AnswerVersion, &expired)
	if err != nil {
		return v, materialError(ctx, err)
	}
	if (v.State == "generating" || v.State == "assessing") && expired {
		v.State = "unknown"
	}
	if v.Answer != "" {
		ref, rule := v.HiddenReference, v.HiddenRule
		v.Reference = &ref
		v.Rule = &rule
	}
	v.SourceCurrent, err = recheckSourceCurrent(ctx, tx, p, v.Submission, v.Publication)
	return
}
func (s *Store) Recheck(ctx context.Context, p identity.Principal, id string) (v Recheck, err error) {
	if !materials.ValidID(id) {
		return v, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error { var e error; v, e = readRecheck(ctx, tx, p, id); return e })
	return
}
func (s *Store) Rechecks(ctx context.Context, p identity.Principal, submission string, publication uint64, criterion, before string) (out []Recheck, err error) {
	out = []Recheck{}
	if !materials.ValidID(submission) || publication < 2 || !materials.ValidID(criterion) {
		return out, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		// Loading the subject checks ownership without reopening a withdrawn review.
		if _, e := loadGradeSubject(ctx, tx, p, submission, false); e != nil {
			return e
		}
		rows, e := tx.QueryContext(ctx, `SELECT id FROM student_review_rechecks WHERE user_id=? AND class_id=? AND submission_id=? AND publication_version=? AND criterion_id=? AND (?='0' OR id<?) ORDER BY id DESC LIMIT 20`, p.UserID, p.ClassID, submission, publication, criterion, before, before)
		if e != nil {
			return e
		}
		ids := []string{}
		for rows.Next() {
			var id string
			if e = rows.Scan(&id); e != nil {
				rows.Close()
				return e
			}
			ids = append(ids, id)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, id := range ids {
			v, e := readRecheck(ctx, tx, p, id)
			if e != nil {
				return e
			}
			out = append(out, v)
		}
		return nil
	})
	return
}
func (s *Store) BeginRecheck(ctx context.Context, p identity.Principal, submission string, publication uint64, criterion, request string) (v Recheck, sources []string, started bool, err error) {
	if !materials.ValidID(submission) || publication < 2 || !materials.ValidID(criterion) || !teachingKey(request) {
		return v, nil, false, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var id string
		e := tx.QueryRowContext(ctx, "SELECT id FROM student_review_rechecks WHERE user_id=? AND class_id=? AND request_id=? FOR UPDATE", p.UserID, p.ClassID, request).Scan(&id)
		if e == nil {
			v, e = readRecheck(ctx, tx, p, id)
			if e == nil && (v.Submission != submission || v.Publication != publication || v.Criterion != criterion) {
				e = identity.ErrConflict
			}
			return e
		}
		if !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		sources, e = recheckFeedback(ctx, tx, p, submission, publication, criterion)
		if e != nil {
			return e
		}
		attempt, e := recheckAttempt()
		if e != nil {
			return e
		}
		r, e := tx.ExecContext(ctx, `INSERT INTO student_review_rechecks(user_id,class_id,submission_id,publication_version,criterion_id,request_id,question,reference_answer,review_rule,student_answer,evidence,feedback,next_step,generation_attempt,deadline_at) VALUES(?,?,?,?,?,?,'','','','','','','',?,UTC_TIMESTAMP(3)+INTERVAL 45 SECOND)`, p.UserID, p.ClassID, submission, publication, criterion, request, attempt)
		if e != nil {
			return e
		}
		n, e := r.LastInsertId()
		if e != nil {
			return e
		}
		v, e = readRecheck(ctx, tx, p, strconv.FormatInt(n, 10))
		started = e == nil
		return e
	})
	return
}
func (s *Store) FinishRecheckQuestion(ctx context.Context, p identity.Principal, v Recheck, q RecheckQuestion) (out Recheck, err error) {
	if !q.Valid() {
		return out, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		current, e := readRecheck(ctx, tx, p, v.ID)
		if e != nil {
			return e
		}
		if current.State != "generating" || current.Version != v.Version || current.GenerationAttempt != v.GenerationAttempt || !current.SourceCurrent {
			return identity.ErrConflict
		}
		if _, e = recheckFeedback(ctx, tx, p, v.Submission, v.Publication, v.Criterion); e != nil {
			return e
		}
		subject, e := loadGradeSubject(ctx, tx, p, v.Submission, false)
		if e != nil {
			return e
		}
		normalize := func(s string) string { return strings.Join(strings.Fields(s), "") }
		if normalize(q.Question) == normalize(subject.Question) {
			return identity.ErrInvalid
		}
		_, e = tx.ExecContext(ctx, `UPDATE student_review_rechecks SET question=?,reference_answer=?,review_rule=?,state='ready',version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?`, q.Question, q.Reference, q.Rule, v.ID)
		if e != nil {
			return e
		}
		out, e = readRecheck(ctx, tx, p, v.ID)
		return e
	})
	return
}
func (s *Store) BeginRecheckAnswer(ctx context.Context, p identity.Principal, id string, in RecheckSubmit) (v Recheck, started bool, err error) {
	if !materials.ValidID(id) || in.Expected < 1 || !teachingKey(in.Request) || !materials.Text(in.Answer, 1, 4000) {
		return v, false, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var e error
		v, e = readRecheck(ctx, tx, p, id)
		if e != nil {
			return e
		}
		if v.AnswerRequest != "" {
			if v.AnswerRequest != in.Request || v.AnswerVersion != in.Expected || v.Answer != in.Answer {
				return identity.ErrConflict
			}
			return nil
		}
		if v.State != "ready" || v.Version != in.Expected || !v.SourceCurrent {
			return identity.ErrConflict
		}
		if _, e = recheckFeedback(ctx, tx, p, v.Submission, v.Publication, v.Criterion); e != nil {
			return e
		}
		attempt, e := recheckAttempt()
		if e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, `UPDATE student_review_rechecks SET student_answer=?,answer_request=?,answer_version=?,assessment_attempt=?,state='assessing',version=version+1,deadline_at=UTC_TIMESTAMP(3)+INTERVAL 45 SECOND,updated_at=UTC_TIMESTAMP(3) WHERE id=?`, in.Answer, in.Request, in.Expected, attempt, id)
		if e != nil {
			return e
		}
		v, e = readRecheck(ctx, tx, p, id)
		started = e == nil
		return e
	})
	return
}
func (s *Store) FinishRecheckAssessment(ctx context.Context, p identity.Principal, v Recheck, a RecheckAssessment) (out Recheck, err error) {
	if !a.Valid(v.Answer) {
		return out, identity.ErrInvalid
	}
	err = s.recheckTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		current, e := readRecheck(ctx, tx, p, v.ID)
		if e != nil {
			return e
		}
		if current.State != "assessing" || current.Version != v.Version || current.AssessmentAttempt != v.AssessmentAttempt || !current.SourceCurrent {
			return identity.ErrConflict
		}
		if _, e = recheckFeedback(ctx, tx, p, v.Submission, v.Publication, v.Criterion); e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, `UPDATE student_review_rechecks SET evidence=?,feedback=?,next_step=?,result=?,state='reviewed',version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?`, a.Evidence, a.Feedback, a.NextStep, a.Result, v.ID)
		if e != nil {
			return e
		}
		out, e = readRecheck(ctx, tx, p, v.ID)
		return e
	})
	return
}
func (s *Store) FailRecheck(ctx context.Context, id, attempt, phase, state string) error {
	if (phase != "generating" && phase != "assessing") || (state != "failed" && state != "unknown") {
		return identity.ErrInvalid
	}
	column := "generation_attempt"
	if phase == "assessing" {
		column = "assessment_attempt"
	}
	_, e := s.DB.ExecContext(ctx, "UPDATE student_review_rechecks SET state=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND "+column+"=? AND state=?", state, id, attempt, phase)
	return e
}
