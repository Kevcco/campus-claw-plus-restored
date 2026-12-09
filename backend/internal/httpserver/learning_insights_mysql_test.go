package httpserver_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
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

type insightsHelpModel struct{ assistantModelFixture }

func (m *insightsHelpModel) Open(_ context.Context, in assistant.Input) (assistant.Stream, error) {
	m.opens.Add(1)
	return &assistantTestStream{owner: &m.assistantModelFixture, question: in.Question}, nil
}

func testLearningInsights(t *testing.T, base assistant.Store) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: base.DB}
	for _, install := range []func(context.Context) error{repo.InstallAssignmentGrading, repo.InstallGradeReview} {
		if err := install(ctx); err != nil {
			t.Fatal(err)
		}
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := base.DB.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO classes(id,stable_key,name) VALUES(9710,'insights-a','甲班'),(9711,'insights-b','乙班')")
	auth := assistantAuthFixture{}
	for _, account := range []struct {
		id, class int
		role      string
	}{{9720, 9710, "teacher"}, {9721, 9710, "student"}, {9722, 9710, "student"}, {9723, 9711, "teacher"}} {
		id := strconv.Itoa(account.id)
		session := fmt.Sprintf("%032x", account.id)
		exec("INSERT INTO users(id,username,password_hash,role) VALUES(?,?,'fixture',?)", account.id, "insights-"+id, account.role)
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,?)", account.id, account.class)
		exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,?,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", session, account.id, account.class, fmt.Sprintf("%064x", account.id))
		auth[id] = identity.Principal{UserID: id, ClassID: strconv.Itoa(account.class), Role: account.role, SessionID: session, SessionVersion: 1, ExpiresAt: time.Now().UTC().Add(time.Hour).Format(assignments.Timestamp)}
	}
	for _, id := range []int{9770, 9771, 9772} {
		exec("INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES(?,9710,9720,?,'题干',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3))", id, fmt.Sprintf("示例作业%d", id))
	}
	exec("INSERT INTO learning_assignment_subjects VALUES(9770,9710,'数学'),(9771,9710,'语文')")
	exec("INSERT INTO learning_criterion_topics VALUES(9770,9710,1,1,1,'分数'),(9770,9710,1,2,1,'另版评分标准')")
	mistake := gradereview.Item{CriterionID: "1", Score: 1, MaxScore: 4, Description: "说明推理"}
	full := gradereview.Item{CriterionID: "2", Score: 3, MaxScore: 3, Description: "结果"}
	second := gradereview.Item{CriterionID: "2", Score: 0, MaxScore: 3, Description: "方法"}
	publish := func(id int, version uint64, items ...gradereview.Item) {
		t.Helper()
		raw, err := json.Marshal(gradereview.Publication{Review: gradereview.Review{Version: version, Items: items, Reason: "private-feedback"}, Answer: "private-original"})
		if err != nil {
			t.Fatal(err)
		}
		exec("INSERT INTO submission_publications(submission_id,version,teacher_id,publication) VALUES(?,?,9720,?)", id, version, string(raw))
	}
	for _, s := range []struct{ id, assignment, student int }{{9780, 9770, 9721}, {9781, 9770, 9722}, {9782, 9771, 9721}, {9783, 9772, 9721}, {9784, 9771, 9721}} {
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,?,9710,1,?,'private-answer',UTC_TIMESTAMP(3))", s.id, s.assignment, s.student)
	}
	publish(9780, 2, full)
	publish(9780, 3, mistake, full)
	publish(9781, 2, mistake, second)
	publish(9782, 2, mistake)
	publish(9783, 2, mistake)
	publish(9784, 2, mistake) // archived only
	exec("INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(9780,3,UTC_TIMESTAMP(3)-INTERVAL 1 DAY),(9781,2,UTC_TIMESTAMP(3)-INTERVAL 1 DAY),(9782,2,UTC_TIMESTAMP(3)-INTERVAL 10 DAY),(9783,2,NULL)")
	for i, body := range []string{"首次订正", "再次订正"} {
		in := gradereview.CorrectionInput{ExpectedVersion: uint64(i), Body: body}
		for repeat := 0; repeat < 2; repeat++ {
			if _, err := repo.SavePublicationCorrection(ctx, auth["9721"], "9780", 3, "1", fmt.Sprintf("insights-correction-%d", i), in); err != nil {
				t.Fatal(err)
			}
		}
	}
	// Retests on a superseded publication and unfinished retries must not mask the latest reviewed result.
	for i, r := range []struct {
		v             int
		state, result string
	}{{2, "reviewed", "passed"}, {3, "reviewed", "passed"}, {3, "reviewed", "needs_practice"}, {3, "ready", ""}} {
		exec("INSERT INTO student_review_rechecks(user_id,class_id,submission_id,publication_version,criterion_id,request_id,question,reference_answer,review_rule,student_answer,evidence,feedback,next_step,state,result,generation_attempt,deadline_at,updated_at) VALUES(9721,9710,9780,?,1,?,'题','private-reference','rule','','','','',?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)-INTERVAL ? HOUR)", r.v, fmt.Sprintf("%032x", i+1000), r.state, r.result, fmt.Sprintf("%032x", i+2000), 4-i)
	}
	model := &insightsHelpModel{}
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, base, assistantSources{repo}, model, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: base, Reviews: true})
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	call := func(method, path, actor, body string, want int) string {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, server.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+actor)
		req.Header.Set("Content-Type", "application/json")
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
			t.Fatalf("%s as %s: %d want %d: %s", path, actor, res.StatusCode, want, raw)
		}
		return string(raw)
	}
	const path = "/api/v1/learning-workspace/insights"
	fetch := func(actor, query string) assistant.InsightsPage {
		t.Helper()
		raw := call("GET", path+query, actor, "", 200)
		var page assistant.InsightsPage
		if strings.Contains(raw, "private-") || json.Unmarshal([]byte(raw), &page) != nil {
			t.Fatal("invalid projection", raw)
		}
		if _, err := time.Parse(time.RFC3339Nano, page.AsOf); err != nil {
			t.Fatal(err)
		}
		return page
	}
	call("GET", path, "", "", 401)
	for _, bad := range []string{"?class_id=9711", "?days=29", "?days=7&days=30", "?page=0", "?state=other"} {
		call("GET", path+bad, "9720", "", 400)
	}
	if v := fetch("9723", "?days=all"); v.Total != 0 || len(v.Subjects) != 0 || len(v.Topics) != 0 {
		t.Fatal("cross-class rows", v)
	}
	student := fetch("9721", "")
	if student.Total != 1 || len(student.Items) != 1 || student.Totals != (assistant.InsightTotals{Mistakes: 1, Corrected: 1, NeedsPractice: 1}) {
		t.Fatal(student)
	}
	item := student.Items[0]
	if item.Topic != "分数" || item.SubmissionID != "9780" || item.PublicationVersion != 3 || !item.Corrected || item.RecheckResult != "needs_practice" {
		t.Fatal(item)
	}
	for _, date := range []*string{item.PublishedAt, item.CorrectedAt, item.RecheckedAt} {
		if date == nil {
			t.Fatal("missing date")
		}
		if _, err := time.Parse(time.RFC3339Nano, *date); err != nil {
			t.Fatal(err)
		}
	}
	if p := fetch("9722", "?days=all"); p.Total != 2 || p.Totals.Corrected != 0 || p.Totals.Unreviewed != 2 {
		t.Fatal("peer data", p)
	}
	teacher := fetch("9720", "?detail=all")
	if teacher.Total != 4 || teacher.Totals != (assistant.InsightTotals{Mistakes: 3, Corrected: 1, NeedsPractice: 1, Unreviewed: 2}) ||
		len(teacher.Subjects) != 1 || teacher.Subjects[0] != (assistant.SubjectInsight{Subject: "数学", Students: 2, Assignments: 1, Mistakes: 3, Corrected: 1}) ||
		len(teacher.Topics) != 2 || teacher.Topics[0] != (assistant.TopicInsight{Subject: "数学", Topic: "分数", Mistakes: 2, Corrected: 1}) {
		t.Fatal(teacher)
	}
	if v := fetch("9720", "?days=30&subject="+url.QueryEscape("语文")); v.Total != 1 || v.Items[0].SubmissionID != "9782" || len(v.Subjects) != 2 {
		t.Fatal(v)
	}
	if v := fetch("9721", "?days=all&subject="); v.Total != 1 || v.Items[0].SubmissionID != "9783" || v.Items[0].PublishedAt != nil {
		t.Fatal(v)
	}
	if v := fetch("9720", "?topic=&state=pending"); v.Total != 1 || v.Items[0].CriterionID != "2" {
		t.Fatal(v)
	}
	if v := fetch("9721", "?state=passed"); v.Total != 0 {
		t.Fatal(v)
	}
	if v := fetch("9721", "?state=needs_practice&page=2"); v.Total != 1 || len(v.Items) != 0 {
		t.Fatal(v)
	}
	// The original message route must reject another student and a stale version
	// before either the model or the idempotency key is consumed.
	help := func(actor string, version int, want int) {
		t.Helper()
		cid, err := base.Create(ctx, auth[actor])
		if err != nil {
			t.Fatal(err)
		}
		const key = "insights-private-help-request"
		body := fmt.Sprintf(`{"client_message_id":"%s","content":"请给我一个提示","personal":true,"mistake_source":{"submission_id":"9780","publication_version":%d,"criterion_id":"1"}}`, key, version)
		before := model.opens.Load()
		response := call("POST", "/api/v1/conversations/"+cid+"/messages", actor, body, want)
		var n int
		if err := base.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM assistant_turns WHERE conversation_id=? AND client_message_id=?", cid, key).Scan(&n); err != nil {
			t.Fatal(err)
		}
		if want == http.StatusOK {
			if n != 1 || model.opens.Load() != before+1 || !strings.Contains(response, "event: done") {
				t.Fatal("valid private help did not complete")
			}
		} else if n != 0 || model.opens.Load() != before {
			t.Fatalf("invalid help consumed turn or model: %d", n)
		}
	}
	help("9721", 3, 200)
	help("9722", 3, 404)
	help("9721", 2, 409)
	// Republish without touching history, then withdraw while leaving all publication versions intact.
	publish(9780, 4, mistake, full)
	exec("UPDATE classroom_publication_heads SET version=4,published_at=UTC_TIMESTAMP(3) WHERE submission_id=9780")
	if v := fetch("9721", ""); v.Total != 1 || v.Totals.Corrected != 0 || v.Totals.NeedsPractice != 0 || v.Items[0].PublicationVersion != 4 {
		t.Fatal(v)
	}
	help("9721", 3, 409)
	// The legacy withdrawal mechanism removes the current publication and retains
	// its head. The remaining older publication must not become visible again.
	exec("DELETE FROM submission_publications WHERE submission_id=9780 AND version=4")
	if v := fetch("9721", ""); v.Total != 0 || len(v.Subjects) != 0 {
		t.Fatal("withdrawn current version exposed archive", v)
	}
	help("9721", 4, 409)
	exec("DELETE FROM classroom_publication_heads WHERE submission_id=9780")
	if v := fetch("9721", ""); v.Total != 0 || len(v.Subjects) != 0 || len(v.Topics) != 0 {
		t.Fatal("withdrawn publication", v)
	}
	help("9721", 4, 409)

	// Move the same timestamp just inside and outside each window, so a unit,
	// timezone or inclusivity error cannot be hidden by today's sample rows.
	for _, days := range []int{7, 30} {
		for _, delta := range []int{-1, 1} {
			exec("UPDATE classroom_publication_heads SET published_at=UTC_TIMESTAMP(3)-INTERVAL ? DAY+INTERVAL ? MINUTE WHERE submission_id=9782", days, delta)
			v := fetch("9721", "?days="+strconv.Itoa(days)+"&subject="+url.QueryEscape("语文"))
			if (v.Total == 1) != (delta > 0) {
				t.Fatalf("%d-day window offset %d: %#v", days, delta, v)
			}
		}
	}

	// Tie timestamps on 24 deductions. Pages must have a stable, complete order.
	items := make([]gradereview.Item, 8)
	for i := range items {
		items[i] = gradereview.Item{CriterionID: strconv.Itoa(i + 1), Score: 1, MaxScore: 2, Description: "评分项"}
	}
	for id := 9790; id <= 9792; id++ {
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,9772,9710,1,9722,'作答',UTC_TIMESTAMP(3))", id)
		publish(id, 2, items...)
		exec("INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(?,2,UTC_DATE())", id)
	}
	first := fetch("9722", "?subject=")
	last := fetch("9722", "?subject=&page=2")
	if first.Total != 24 || last.Total != 24 || len(first.Items) != 20 || len(last.Items) != 4 || last.Items[0].SubmissionID != "9790" || last.Items[0].CriterionID != "5" {
		t.Fatal("unstable detail pagination", first, last)
	}
	t.Run("targeted practice", func(t *testing.T) { testPracticeFlow(t, base, auth) })
	t.Run("targeted practice HTTP lifecycle", func(t *testing.T) { testPracticeHTTP(t, base, auth) })
}
