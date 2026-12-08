package httpserver_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

type practiceTestModel struct {
	calls []assistant.Input
	next  func()
	fail  bool
}

func (m *practiceTestModel) Open(ctx context.Context, in assistant.Input) (assistant.Stream, error) {
	scope, ok := identity.ModelScopeFrom(ctx)
	if !ok || scope.Principal.UserID != "9720" {
		return nil, identity.ErrForbidden
	}
	m.calls = append(m.calls, in)
	if m.next != nil {
		m.next()
		m.next = nil
	}
	if m.fail {
		return nil, assistant.ErrInterrupted
	}
	return &practiceTestStream{}, nil
}

type practiceTestStream struct{ emitted bool }

func (s *practiceTestStream) Next(context.Context) (assistant.Event, error) {
	if !s.emitted {
		s.emitted = true
		return assistant.Event{Kind: "token", Text: `{"questions":[{"text":"写出一个等值分数。","criterion":"变换后数值相等。","max_score":100}]}`}, nil
	}
	return assistant.Event{Kind: "done"}, nil
}
func (s *practiceTestStream) Close() error { return nil }

func testPracticeHTTP(t *testing.T, db assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	model := &practiceTestModel{}
	const origin = "https://campus.test"
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	repo := &mysqlstore.Store{DB: db.DB, AssignmentGrading: true}
	assignmentAPI := httpserver.AssignmentsHandler(logger, auth, &assignments.Service{Repo: repo, Limiter: assignments.NewLimiter(nil)}, origin, http.NotFoundHandler())
	reviewAPI := httpserver.GradeReviewHandler(logger, auth, repo, origin, assignmentAPI)
	server := httptest.NewTLSServer(httpserver.AssistantHandler(logger, auth, db, nil, model, origin, reviewAPI, &httpserver.Workspace{Store: db, Reviews: true}))
	defer server.Close()
	const root = "/api/v1/learning-workspace/practice"
	call := func(actor, method, path string, body any, want int, out any) {
		t.Helper()
		var reader io.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			reader = strings.NewReader(string(raw))
		}
		if !strings.HasPrefix(path, "/api/v1/") {
			path = root + path
		}
		req, err := http.NewRequest(method, server.URL+path, reader)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		if method == "POST" && strings.HasSuffix(path, "/submissions") {
			req.Header.Set("Idempotency-Key", "practice-http-submission")
		}
		if actor != "" {
			req.Header.Set("Authorization", "Bearer "+actor)
		}
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Fatalf("%s %s status %d want %d, %s", method, path, res.StatusCode, want, raw)
		}
		if out != nil {
			if err = json.Unmarshal(raw, out); err != nil {
				t.Fatal(err)
			}
		}
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.DB.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	const teacher = "9720"
	const other = "9723"
	const text = "只有这段讲义应当发送。分数可以通分。"
	const student = "9721"
	const peer = "9722"
	// Supply a fresh current deduction. The preceding insights tests intentionally
	// supersede or withdraw their own publications.
	exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(78978,9770,9710,1,9721,'分子加一',UTC_TIMESTAMP(3))")
	sourceReview := gradereview.Publication{Answer: "分子加一", Review: gradereview.Review{Version: 2, Reason: "复习等值分数", MaxTotal: 100, Items: []gradereview.Item{{CriterionID: "1", MaxScore: 100, Description: "说明分数等值"}}}}
	sourceJSON, err := json.Marshal(sourceReview)
	if err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO submission_publications(submission_id,version,teacher_id,publication) VALUES(78978,2,9720,?)", string(sourceJSON))
	exec("INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(78978,2,UTC_TIMESTAMP(3))")
	exec("INSERT INTO materials(id,class_id,created_by,title,version,index_status,raw_bytes,size_bytes,body,created_at) VALUES(78977,9710,9720,'复练讲义',1,'ready',?,?,?,UTC_TIMESTAMP(3))", []byte(text), len([]byte(text)), text)
	var page assistant.PracticeCandidatesPage
	const path = "/candidates?subject=%E6%95%B0%E5%AD%A6&topic=%E5%88%86%E6%95%B0&days=7"
	call("", "GET", path, nil, 401, nil)
	call("9721", "GET", path, nil, 403, nil)
	call(teacher, "GET", path+"&class_id=9711", nil, 400, nil)
	call(teacher, "GET", path, nil, 200, &page)
	if len(page.Items) < 1 || page.Items[0].StudentID != student {
		t.Fatal("expected a current student")
	}
	draft := assistant.PracticeDraftInput{Subject: "数学", Topic: "分数", Days: "7", AsOf: page.AsOf, Title: "小组单题", MaterialID: "78977", MaterialVersion: 1, Deadline: time.Now().UTC().Add(time.Hour).Format(time.RFC3339), Students: page.Items[:1], Questions: []assistant.PracticeQuestion{}}
	var v assistant.PracticeDraftView
	call(teacher, "POST", "/drafts", draft, 200, &v)
	route := "/drafts/" + v.ID
	call(other, "GET", route, nil, 404, nil)
	call("9721", "GET", route, nil, 403, nil)
	action := func(key int) map[string]any {
		return map[string]any{"expected_version": v.Version, "request_id": fmt.Sprintf("%032x", key)}
	}
	var got assistant.PracticeSuggestion
	call(teacher, "POST", route+"/generate", action(871), 200, &got)
	call(teacher, "POST", route+"/generate", action(871), 200, &got)
	if len(model.calls) != 1 || len(got.Questions) != 1 || got.Excerpt != text || got.MaterialVersion != 1 {
		t.Fatal("incorrect generation receipt", got)
	}
	sent := model.calls[0]
	var source map[string]string
	if len(sent.Sources) != 1 || json.Unmarshal([]byte(sent.Sources[0]), &source) != nil || len(source) != 2 || source["topic"] != "分数" || source["excerpt"] != text || sent.Purpose != "knowledge-point-practice" {
		t.Fatal("unexpected data sent to model")
	}
	// A completed suggestion does not publish or change the teacher's draft.
	call(teacher, "GET", route, nil, 200, &v)
	if v.Version != 1 || len(v.Questions) != 0 || v.AssignmentID != "" {
		t.Fatal("generation modified draft")
	}
	draft.ExpectedVersion = v.Version
	draft.Title = "保留我编辑的题目"
	model.next = func() {
		if _, err := db.SavePracticeDraft(ctx, auth[teacher], v.ID, draft); err != nil {
			t.Error(err)
		}
	}
	call(teacher, "POST", route+"/generate", action(872), 409, nil)
	call(teacher, "GET", route, nil, 200, &v)
	if v.Title != draft.Title || v.Version != 2 {
		t.Fatal("late generation overwrote edit")
	}
	model.fail = true
	call(teacher, "POST", route+"/generate", action(873), 503, nil)
	call(teacher, "POST", route+"/generate", action(873), 409, nil)
	call(teacher, "POST", route+"/generate", action(874), 409, nil)
	if len(model.calls) != 3 {
		t.Fatal("unknown dispatch sent more than once")
	}
	exec("UPDATE materials SET version=2 WHERE id=78977")
	call(teacher, "POST", route+"/generate", action(875), 409, nil)
	if len(model.calls) != 3 {
		t.Fatal("stale source sent")
	}
	draft.ExpectedVersion = v.Version
	draft.MaterialID = ""
	draft.MaterialVersion = 0
	draft.Questions = got.Questions
	call(teacher, "PUT", route, draft, 200, &v)
	var published assistant.PracticePublished
	call(teacher, "POST", route+"/publish", action(876), 200, &published)
	call(teacher, "POST", route+"/publish", action(876), 200, &published)
	var progress assistant.PracticeProgress
	progressPath := "/assignments/" + published.AssignmentID
	call(student, "GET", progressPath, nil, 200, &progress)
	if len(progress.Students) != 1 || progress.Students[0].StudentID != student || progress.Students[0].State != "pending" || len(progress.Students[0].Sources) != 1 || !progress.Students[0].Sources[0].Available {
		t.Fatal("unexpected roster")
	}
	call(other, "GET", progressPath, nil, 404, nil)
	call(peer, "GET", progressPath, nil, 404, nil)
	sourceRef := progress.Students[0].Sources[0]
	from := fmt.Sprintf("/from/%s/%d/%s", sourceRef.SubmissionID, sourceRef.PublicationVersion, sourceRef.CriterionID)
	var linked assistant.PracticeLinks
	call(student, "GET", from, nil, 200, &linked)
	if len(linked.Items) != 1 || linked.Items[0].AssignmentID != published.AssignmentID {
		t.Fatal("original deduction does not link to the published practice", linked)
	}
	call(peer, "GET", from, nil, 404, nil)
	assignmentPath := "/api/v1/assignments/" + linked.Items[0].AssignmentID
	var assignment assignments.Assignment
	call(student, "GET", assignmentPath, nil, 200, &assignment)
	call(peer, "GET", assignmentPath, nil, 404, nil)
	const answer = "把分子和分母同时乘以二，二分之一等于四分之二。"
	submit := map[string]any{"assignment_version": assignment.Version, "answer": answer}
	var accepted assignments.Accepted
	call(peer, "POST", assignmentPath+"/submissions", submit, 404, nil)
	call(student, "POST", assignmentPath+"/submissions", submit, 202, &accepted)
	checkProgress := func(state string, visible bool) {
		t.Helper()
		for _, actor := range []string{teacher, student} {
			var view assistant.PracticeProgress
			call(actor, "GET", progressPath, nil, 200, &view)
			if len(view.Students) != 1 || view.Students[0].StudentID != student || view.Students[0].State != state || len(view.Students[0].Submissions) != 1 ||
				view.Students[0].Submissions[0] != (assistant.PracticeSubmission{SubmissionID: accepted.SubmissionID, Published: visible}) {
				t.Fatalf("%s: unexpected %s progress: %#v", actor, state, view)
			}
		}
	}
	checkProgress("submitted", false)
	gradePath := "/api/v1/submissions/" + accepted.SubmissionID + "/grade"
	call(student, "GET", gradePath, nil, 404, nil)
	var marking gradereview.View
	call(teacher, "GET", gradePath, nil, 200, &marking)
	if len(marking.Standards) != 1 || marking.Standards[0].Description != got.Questions[0].Criterion {
		t.Fatal("practice marking rubric does not match the adopted question", marking)
	}
	const feedback = "等值分数正确，也解释了分子和分母的变化。"
	input := gradereview.ReviewInput{ExpectedVersion: marking.Version, Items: []gradereview.Score{{CriterionID: marking.Standards[0].ID, Score: marking.Standards[0].MaxScore}}, Reason: feedback}
	var review gradereview.Review
	call(teacher, "PUT", gradePath, input, 200, &review)
	call(student, "GET", gradePath, nil, 404, nil)
	checkProgress("submitted", false)
	call(teacher, "POST", gradePath+"/publish", map[string]uint64{"expected_version": review.Version}, 200, nil)
	checkProgress("published", true)
	var result gradereview.View
	call(student, "GET", gradePath, nil, 200, &result)
	if result.Published == nil || result.Draft != nil || result.Published.Answer != answer || result.Published.Review.Reason != feedback || result.Published.Review.Total != got.Questions[0].MaxScore {
		t.Fatal("student did not receive their final practice review", result)
	}
	call(peer, "GET", gradePath, nil, 404, nil)
	call(other, "GET", gradePath, nil, 404, nil)
	correctionPath := fmt.Sprintf("/api/v1/submissions/%s/grade/publications/%d/mistakes/%s/correction", sourceRef.SubmissionID, sourceRef.PublicationVersion, sourceRef.CriterionID)
	var old gradereview.CorrectionView
	call(student, "GET", correctionPath, nil, 200, &old)
	if old.Answer != sourceReview.Answer || old.Feedback != sourceReview.Review.Reason || old.Correction != nil {
		t.Fatal("original deduction was altered by practice grading", old)
	}
	call(peer, "GET", correctionPath, nil, 404, nil)
}
