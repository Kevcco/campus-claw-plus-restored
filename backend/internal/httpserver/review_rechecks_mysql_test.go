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

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

type recheckModel struct {
	t       *testing.T
	calls   int
	result  string
	unknown bool
	before  func()
}

func (m *recheckModel) Open(ctx context.Context, in assistant.Input) (assistant.Stream, error) {
	m.t.Helper()
	scope, ok := identity.ModelScopeFrom(ctx)
	if !ok || scope.Principal.UserID != "803" || scope.Principal.Role != "student" {
		m.t.Fatal("recheck model owner not trusted student")
	}
	m.calls++
	if m.before != nil {
		m.before()
	}
	text := `{"question":"化简(y²-9)/(y-3)，写出原式条件。","reference":"y+3，且y≠3","rule":"结果和原式条件都正确才通过。"}`
	if in.Purpose == "review-recheck-assess" {
		var data map[string]string
		if json.Unmarshal([]byte(in.Sources[0]), &data) != nil {
			m.t.Fatal("assessment input")
		}
		evidence := data["answer"]
		if m.result == "fabricated" {
			evidence = "根本不存在的原文"
		}
		result := m.result
		if result == "fabricated" {
			result = "passed"
		}
		raw, _ := json.Marshal(mysqlstore.RecheckAssessment{Result: result, Evidence: evidence, Feedback: "依据本次作答核对条件。", NextStep: "再检查原分母。"})
		text = string(raw)
	} else if in.Purpose != "review-recheck-question" {
		m.t.Fatal("unexpected purpose")
	}
	return &recheckStream{text: text, unknown: m.unknown}, nil
}

type recheckStream struct {
	text          string
	unknown, sent bool
}

func (s *recheckStream) Next(context.Context) (assistant.Event, error) {
	if s.unknown {
		return assistant.Event{}, io.ErrUnexpectedEOF
	}
	if s.sent {
		return assistant.Event{Kind: "done"}, nil
	}
	s.sent = true
	return assistant.Event{Kind: "token", Text: s.text}, nil
}
func (*recheckStream) Close() error { return nil }

func testReviewRechecks(t *testing.T, base assistant.Store) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: base.DB}
	if e := repo.InstallGradeReview(ctx); e != nil {
		t.Fatal(e)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := base.DB.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO users(id,username,password_hash,role) VALUES(804,'recheck-peer','fixture','student')")
	exec("INSERT INTO class_memberships(user_id,class_id) VALUES(804,801)")
	exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,804,801,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", fmt.Sprintf("%032x", 804), fmt.Sprintf("%064x", 804))
	auth := assistantAuthFixture{}
	for _, id := range []int{801, 803, 804} {
		role := "student"
		if id == 801 {
			role = "teacher"
		}
		auth[fmt.Sprint(id)] = identity.Principal{UserID: fmt.Sprint(id), ClassID: "801", Role: role, SessionID: fmt.Sprintf("%032x", id), SessionVersion: 1, ExpiresAt: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}
	}
	a, e := repo.CreateAssignment(ctx, auth["801"], assignments.CreateInput{Title: "复测独立作业", Description: "化简x/x并说明条件", Deadline: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}, func() error { return nil })
	if e != nil {
		t.Fatal(e)
	}
	if e = repo.CreateAssignmentRubric(ctx, auth["801"], a.ID, assignmentgrading.RubricInput{AssignmentVersion: 1, Criteria: []teachingskills.Criterion{{ID: "1", Description: "化简为1，且x不为0", MaxScore: 10000}}}); e != nil {
		t.Fatal(e)
	}
	assignment := a.ID
	t.Run("teacher metadata persists and rejects forbidden or stale changes", func(t *testing.T) {
		testLearningLabels(t, base, auth, assignment)
	})
	accepted, e := repo.SubmitAssignment(ctx, auth["803"], assignment, strings.Repeat("r", 32), assignments.SubmitInput{Answer: "x/x=1，x可以为0", Version: assignments.Version{Value: 1}}, func() error { return nil })
	if e != nil {
		t.Fatal(e)
	}
	review, e := repo.SaveSubmissionReview(ctx, auth["801"], accepted.SubmissionID, gradereview.ReviewInput{ExpectedVersion: 1, Items: []gradereview.Score{{CriterionID: "1", Score: 5000}}, Reason: "原式分母不能为零。"})
	if e != nil {
		t.Fatal(e)
	}
	pub, e := repo.PublishSubmissionGrade(ctx, auth["801"], accepted.SubmissionID, review.Version)
	if e != nil {
		t.Fatal(e)
	}
	original, _ := json.Marshal(pub)
	model := &recheckModel{t: t, result: "passed"}
	handler := httpserver.AssistantHandler(slog.New(slog.NewTextHandler(io.Discard, nil)), auth, base, assistantSources{repo}, model, "https://campus.test", http.NotFoundHandler(), &httpserver.Workspace{Store: base})
	server := httptest.NewTLSServer(handler)
	defer server.Close()
	call := func(actor, method, path string, body any, want int) []byte {
		t.Helper()
		data, _ := json.Marshal(body)
		req, _ := http.NewRequest(method, server.URL+"/api/v1/learning-workspace/rechecks/"+path, strings.NewReader(string(data)))
		req.Header.Set("Authorization", "Bearer "+actor)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://campus.test")
		response, e := server.Client().Do(req)
		if e != nil {
			t.Fatal(e)
		}
		defer response.Body.Close()
		raw, _ := io.ReadAll(response.Body)
		if response.StatusCode != want {
			t.Fatalf("recheck %s %s: %d want%d %s", method, path, response.StatusCode, want, raw)
		}
		return raw
	}
	decode := func(raw []byte) mysqlstore.Recheck {
		t.Helper()
		var v mysqlstore.Recheck
		if e := json.Unmarshal(raw, &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	path := "from/" + accepted.SubmissionID + "/2/1"
	counter := 100
	create := func() mysqlstore.Recheck {
		counter++
		return decode(call("803", "POST", path, map[string]string{"request_id": fmt.Sprintf("%032x", counter)}, 200))
	}
	call("801", "GET", path, nil, 403)
	call("804", "GET", path, nil, 404)
	first := create()
	if first.Question == "" || first.Reference != nil || first.Rule != nil {
		t.Fatal("reference leaked before submit")
	}
	for _, raw := range [][]byte{call("803", "GET", first.ID, nil, 200), call("803", "GET", path, nil, 200)} {
		if strings.Contains(string(raw), "reference") || strings.Contains(string(raw), "review_rule") || strings.Contains(string(raw), "y+3，且y≠3") {
			t.Fatal("hidden answer leaked", string(raw))
		}
	}
	call("804", "GET", first.ID, nil, 404)
	call("801", "GET", first.ID, nil, 403)
	for _, result := range []string{"passed", "needs_practice", "uncertain"} {
		t.Run(result, func(t *testing.T) {
			value := first
			if result != "passed" {
				value = create()
			}
			model.result = result
			in := mysqlstore.RecheckSubmit{Expected: value.Version, Request: fmt.Sprintf("%032x", counter+1000), Answer: "y+3，且y不等于3。"}
			value = decode(call("803", "POST", value.ID+"/submit", in, 200))
			if value.State != "reviewed" || value.Result != result || value.Reference == nil || value.Rule == nil || value.Answer != in.Answer {
				t.Fatal("result evidence incomplete", value)
			}
			calls := model.calls
			again := decode(call("803", "POST", value.ID+"/submit", in, 200))
			if again.Version != value.Version || model.calls != calls {
				t.Fatal("submit replay")
			}
			in.Answer = "另一答案"
			call("803", "POST", value.ID+"/submit", in, 409)
		})
	}
	t.Run("fabricated evidence rejected", func(t *testing.T) {
		v := create()
		model.result = "fabricated"
		in := mysqlstore.RecheckSubmit{Expected: v.Version, Request: strings.Repeat("d", 32), Answer: "我的实际答案"}
		call("803", "POST", v.ID+"/submit", in, 503)
		v = decode(call("803", "GET", v.ID, nil, 200))
		if v.State != "failed" || v.Result != "" || v.Answer != in.Answer {
			t.Fatal("fabricated assessment accepted")
		}
	})
	t.Run("unknown generation not repeated", func(t *testing.T) {
		model.unknown = true
		in := map[string]string{"request_id": strings.Repeat("e", 32)}
		call("803", "POST", path, in, 503)
		calls := model.calls
		v := decode(call("803", "POST", path, in, 200))
		if v.State != "unknown" || v.Reference != nil || model.calls != calls {
			t.Fatal("unknown generation replayed")
		}
		model.unknown = false
	})
	// None of the model decisions changes the publication or correction tables.
	again, e := repo.PublishSubmissionGrade(ctx, auth["801"], accepted.SubmissionID, review.Version)
	if e != nil {
		t.Fatal(e)
	}
	unchanged, _ := json.Marshal(again)
	if string(original) != string(unchanged) {
		t.Fatal("recheck changed teacher grade")
	}
	t.Run("teacher correction preserves old private history", func(t *testing.T) {
		pending := create()
		model.result = "passed"
		changed, e := repo.SaveSubmissionReview(ctx, auth["801"], accepted.SubmissionID, gradereview.ReviewInput{ExpectedVersion: 2, Items: []gradereview.Score{{CriterionID: "1", Score: 6000}}, Reason: "更正后的反馈"})
		if e != nil {
			t.Fatal(e)
		}
		if _, e = repo.PublishSubmissionGrade(ctx, auth["801"], accepted.SubmissionID, changed.Version); e != nil {
			t.Fatal(e)
		}
		v := decode(call("803", "GET", pending.ID, nil, 200))
		if v.SourceCurrent || v.Reference != nil {
			t.Fatal("old source misrepresented")
		}
		call("803", "POST", pending.ID+"/submit", mysqlstore.RecheckSubmit{Expected: v.Version, Request: strings.Repeat("f", 32), Answer: "新作答"}, 409)
		call("803", "POST", path, map[string]string{"request_id": strings.Repeat("1", 32)}, 409)
		var history []mysqlstore.Recheck
		if json.Unmarshal(call("803", "GET", path, nil, 200), &history) != nil || len(history) < 5 {
			t.Fatal("old evidence lost")
		}
		for _, v := range history {
			if v.SourceCurrent {
				t.Fatal("old history attached to new feedback")
			}
		}
	})
	if e = base.Install(ctx); e != nil {
		t.Fatal("recheck repeated install", e)
	}
}
