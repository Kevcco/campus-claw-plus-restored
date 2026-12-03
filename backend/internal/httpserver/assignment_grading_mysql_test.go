package httpserver_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

func TestAssignmentGradingIsolatedHTTPSMySQL(t *testing.T) {
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	if dsn == "" {
		t.Skip("isolated MySQL fixture required")
	}
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal("isolated database unavailable")
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	migration := migrations.Executor{DB: db, Database: cfg.DBName}
	if err = migration.Up(ctx, 9); err != nil {
		t.Fatal(err)
	}
	repo := &mysqlstore.Store{DB: db, AssignmentGrading: true}
	repo.AssignmentReceipt = repo.WriteGradeReceipt
	reviewEnabled := os.Getenv("ASSIGNMENT_GRADE_REVIEW_TEST") == "1"
	skillsEnabled := os.Getenv("ASSIGNMENT_LEARNING_SKILLS_TEST") == "1"
	if repo.CheckAssignmentGrading(ctx) == nil {
		t.Fatal("grading started without its schema")
	}
	for range 2 {
		if err = repo.InstallAssignmentGrading(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if reviewEnabled {
		if repo.CheckGradeReview(ctx) == nil {
			t.Fatal("grade review started without its schema")
		}
		for range 2 {
			if err = repo.InstallGradeReview(ctx); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err = migration.Check(ctx, 9); err != nil {
		t.Fatal(err)
	}
	for _, sql := range []string{
		"INSERT INTO users(id,username,password_hash,role) VALUES (1,'student','fixture','student'),(2,'teacher','fixture','teacher'),(3,'other','fixture','teacher'),(4,'peer','fixture','student')",
		"INSERT INTO classes(id,stable_key,name) VALUES (1,'source','source'),(2,'other','other')",
		"INSERT INTO class_memberships(user_id,class_id) VALUES (1,1),(2,1),(3,2),(4,1)",
		`INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES
(REPEAT('1',32),1,1,1,1,UNHEX(REPEAT('01',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('2',32),2,1,1,1,UNHEX(REPEAT('02',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('3',32),3,2,1,1,UNHEX(REPEAT('03',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR),
(REPEAT('4',32),4,1,1,1,UNHEX(REPEAT('04',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)`,
		"INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES(1,1,2,'习题','计算 3+4',UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,1,UTC_TIMESTAMP(3))",
	} {
		if _, err = db.ExecContext(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	expires := time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)
	student := identity.Principal{UserID: "1", ClassID: "1", Role: "student", SessionID: strings.Repeat("1", 32), SessionVersion: 1, ExpiresAt: expires}
	teacher := identity.Principal{UserID: "2", ClassID: "1", Role: "teacher", SessionID: strings.Repeat("2", 32), SessionVersion: 1, ExpiresAt: expires}
	other := identity.Principal{UserID: "3", ClassID: "2", Role: "teacher", SessionID: strings.Repeat("3", 32), SessionVersion: 1, ExpiresAt: expires}
	peer := identity.Principal{UserID: "4", ClassID: "1", Role: "student", SessionID: strings.Repeat("4", 32), SessionVersion: 1, ExpiresAt: expires}
	auth := assistantAuthFixture{"student": student, "teacher": teacher, "other": other, "peer": peer}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	origin := "https://campus.test"
	api := httpserver.AssignmentsHandler(logger, auth, &assignments.Service{Repo: repo, Limiter: assignments.NewLimiter(nil)}, origin, http.NotFoundHandler())
	api = httpserver.AssignmentGradingHandler(logger, auth, repo, origin, api)
	if reviewEnabled {
		if err = (assistant.Store{DB: db}).Install(ctx); err != nil {
			t.Fatal(err)
		}
		api = httpserver.GradeReviewHandler(logger, auth, repo, origin, api)
		api = httpserver.VisualGradingHandler(logger, auth, repo, origin, api)
		api = httpserver.ClassroomJourneysHandler(logger, auth, assistant.Store{DB: db}, api)
	}
	var guidePath string
	var learned atomic.Int32
	if skillsEnabled {
		conversations := assistant.Store{DB: db}
		if err = conversations.Install(ctx); err != nil {
			t.Fatal(err)
		}
		conversation, err := conversations.Create(ctx, student)
		if err != nil {
			t.Fatal(err)
		}
		guidePath = "/api/v1/conversations/" + conversation + "/skills/guided-solving"
		seen := sync.Map{}
		model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var in assistant.Input
			if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Attempt) != 32 {
				t.Error("invalid teaching skill gateway request")
				w.WriteHeader(400)
				return
			}
			if _, duplicate := seen.LoadOrStore(in.Attempt, true); duplicate {
				w.WriteHeader(429)
				return
			}
			var result string
			switch in.Purpose {
			case teachingskills.GuidedSolving:
				if in.Question != "计算 3+4" || len(in.Sources) != 0 {
					t.Error("guide used an unexpected payload")
				}
				result = `{"kind":"hint","text":"先把两个加数写出来。","citations":[]}`
			case teachingskills.ErrorExplanation:
				if len(in.Sources) != 1 || !strings.Contains(in.Sources[0], "计算 3+4") ||
					!strings.Contains(in.Sources[0], "需要补齐计算过程") || !strings.Contains(in.Sources[0], `"original_answer":"7"`) {
					t.Error("explanation did not use the authorized publication snapshot")
				}
				result = `{"kind":"explanation","text":"反馈要求把计算过程补充完整。","citations":[]}`
			default:
				t.Error("unknown teaching skill")
				w.WriteHeader(400)
				return
			}
			learned.Add(1)
			w.Header().Set("Content-Type", "application/x-ndjson")
			out := json.NewEncoder(w)
			_ = out.Encode(map[string]string{"kind": "token", "text": result})
			_ = out.Encode(map[string]any{"kind": "done", "usage": assistant.Usage{Input: 20, Output: 10}})
		}))
		defer model.Close()
		api = httpserver.LearningSkillsHandler(logger, auth, conversations, repo,
			teachingskills.Service{Generator: assistant.NewGateway(config.Semantic{URL: model.URL}), Sources: repo}, origin, api)
	}
	site := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !reviewEnabled || r.Header.Get("X-Fixture-Drop-Receipt") != "1" {
			api.ServeHTTP(w, r)
			return
		}
		reply := httptest.NewRecorder()
		api.ServeHTTP(reply, r)
		if reply.Code != http.StatusOK {
			w.WriteHeader(reply.Code)
			return
		}
		connection, _, err := http.NewResponseController(w).Hijack()
		if err != nil {
			w.WriteHeader(500)
			return
		}
		_ = connection.Close()
	}))
	defer site.Close()
	request := func(method, path, token, key, body string, code int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, site.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		resp, err := site.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		payload, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != code {
			t.Fatalf("%s expected %d, got %d %s", path, code, resp.StatusCode, payload)
		}
		return payload
	}
	post := func(path, token, key, body string, code int) []byte {
		t.Helper()
		return request("POST", path, token, key, body, code)
	}
	const submission = `{"assignment_version":1,"answer":"7"}`
	const rubric = `{"assignment_version":1,"criteria":[{"criterion_id":"1","max_score":100,"description":"得出 7"}]}`
	create := func(key string) assignments.Accepted {
		t.Helper()
		var out assignments.Accepted
		payload := post("/api/v1/assignments/1/submissions", "student", key, submission, 202)
		if json.Unmarshal(payload, &out) != nil || out.Status != "pending" {
			t.Fatal("missing accepted submission")
		}
		return out
	}
	old := create("before-rubric-001")
	request("GET", "/api/v1/assignments/1/rubric", "", "", "", 401)
	request("GET", "/api/v1/assignments/1/rubric", "student", "", "", 403)
	request("GET", "/api/v1/assignments/1/rubric", "other", "", "", 404)
	request("GET", "/api/v1/assignments/999/rubric", "teacher", "", "", 404)
	request("GET", "/api/v1/assignments/1/rubric?version=1", "teacher", "", "", 400)
	var emptyRubric assignmentgrading.RubricView
	if json.Unmarshal(request("GET", "/api/v1/assignments/1/rubric", "teacher", "", "", 200), &emptyRubric) != nil || emptyRubric.AssignmentVersion != 1 || emptyRubric.RubricVersion != 0 || emptyRubric.Criteria == nil || len(emptyRubric.Criteria) != 0 {
		t.Fatal("missing explicit empty rubric state")
	}
	post("/api/v1/assignments/1/rubric", "student", "", rubric, 403)
	post("/api/v1/assignments/1/rubric", "other", "", rubric, 404)
	post("/api/v1/assignments/1/rubric", "teacher", "", strings.Replace(rubric, `"assignment_version":1`, `"assignment_version":2`, 1), 409)
	post("/api/v1/assignments/1/rubric", "teacher", "", rubric, 201)
	post("/api/v1/assignments/1/rubric", "teacher", "", rubric, 409)
	for range 2 {
		var savedRubric assignmentgrading.RubricView
		if json.Unmarshal(request("GET", "/api/v1/assignments/1/rubric", "teacher", "", "", 200), &savedRubric) != nil || savedRubric.AssignmentVersion != 1 || savedRubric.RubricVersion != 1 || len(savedRubric.Criteria) != 1 || savedRubric.Criteria[0].ID != "1" || savedRubric.Criteria[0].MaxScore != 100 || savedRubric.Criteria[0].Description != "得出 7" {
			t.Fatal("saved rubric not read back exactly")
		}
	}
	next := create("after-rubric-0001")
	if again := create("after-rubric-0001"); again != next {
		t.Fatal("original 202 not replayed")
	}
	gradePath := "/api/v1/submissions/" + next.SubmissionID + "/grade"
	explainPath := gradePath + "/publications/2/mistakes/1/explanation"
	const guideBody = `{"request_key":"fixture-guide-001","question":"计算 3+4"}`
	const explainRequestID = "fixture-explain-01"
	const explainBody = `{"request_key":"` + explainRequestID + `"}`
	if skillsEnabled {
		post(guidePath, "peer", "", guideBody, 404)
		post(guidePath, "other", "", guideBody, 404)
		post(guidePath, "student", "", `{"request_key":"fixture-guide-001","question":"计算 3+4","class_id":"2"}`, 400)
		post(explainPath, "student", "", explainBody, 404)
		post(explainPath, "teacher", "", explainBody, 403)
		if learned.Load() != 0 {
			t.Fatal("denied request reached the model")
		}
		var reply teachingskills.Reply
		if json.Unmarshal(post(guidePath, "student", "", guideBody, 200), &reply) != nil ||
			reply.Kind != "hint" || reply.Text != "先把两个加数写出来。" {
			t.Fatal("guided-solving response mismatch")
		}
		post(guidePath, "student", "", guideBody, 429)
	}
	if reviewEnabled {
		var view gradereview.View
		if json.Unmarshal(request("GET", gradePath, "teacher", "", "", 200), &view) != nil ||
			view.Version != 1 || len(view.Standards) != 1 || view.Suggestion != nil {
			t.Fatal("expected a new review with its real rubric and no invented advice")
		}
		request("GET", gradePath, "student", "", "", 404)
		request("GET", gradePath, "other", "", "", 404)
		request("PUT", gradePath, "teacher", "", `{"expected_version":1,"items":[{"criterion_id":"1","score":101}],"reason":"超分"}`, 400)
		request("PUT", gradePath, "teacher", "", `{"expected_version":1,"items":[{"criterion_id":"1","score":55}],"reason":"需要补齐计算过程"}`, 200)
		request("PUT", gradePath, "teacher", "", `{"expected_version":1,"items":[{"criterion_id":"1","score":66}],"reason":"陈旧版本"}`, 409)
	}
	owner := strings.Repeat("a", 32)
	claim := func(id string) assignments.Work {
		t.Helper()
		r, err := repo.Ready(ctx, 20)
		if err != nil || len(r) != 1 || r[0].TaskID != id {
			t.Fatalf("unexpected candidates %v, %v", r, err)
		}
		w, err := repo.Claim(ctx, r[0], owner)
		if err != nil {
			t.Fatal(err)
		}
		return w
	}
	var modelCalls atomic.Int32
	var stopInFlight atomic.Bool
	entered := make(chan struct{}, 1)
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input assistant.Input
		if json.NewDecoder(r.Body).Decode(&input) != nil || input.Purpose != teachingskills.Grading ||
			len(input.Sources) != 1 || !strings.Contains(input.Sources[0], `"answer":"7"`) {
			w.WriteHeader(400)
			return
		}
		modelCalls.Add(1)
		if stopInFlight.Load() {
			select {
			case entered <- struct{}{}:
			default:
			}
			<-r.Context().Done()
			return
		}
		w.Header().Set("Content-Type", "application/x-ndjson")
		out := json.NewEncoder(w)
		_ = out.Encode(map[string]string{"kind": "token", "text": `{"items":[{"criterion_id":"1","score":100,"max_score":100,"reason":"得出正确结果。","citations":[]}],"total_score":100,"max_total":100}`})
		_ = out.Encode(map[string]any{"kind": "done", "usage": assistant.Usage{Input: 10, Output: 8}})
	}))
	defer gateway.Close()
	ex := assignmentgrading.Executor{Store: repo, Grader: teachingskills.Service{Generator: assistant.NewGateway(config.Semantic{URL: gateway.URL})}}
	work := claim(next.TaskID)
	stale := work
	stale.Lease.Epoch++
	if _, err := ex.Execute(ctx, stale); !errors.Is(err, assignments.ErrLeaseLost) || modelCalls.Load() != 0 {
		t.Fatalf("stale executor was not rejected: %v", err)
	}
	payload, err := ex.Execute(ctx, work)
	if err != nil || modelCalls.Load() != 1 {
		t.Fatalf("authorized grade failed: %v", err)
	}
	t.Run("visual pre-send authority checks actual membership and cancellation", func(t *testing.T) {
		testVisualSendAuthority(t, ctx, repo, work.Lease)
	})
	t.Run("durable route evidence and role isolation", func(t *testing.T) {
		route := assignmentgrading.RouteRecommendation{Mode: "ocr", Reason: "可用文字", Policy: assignmentgrading.RoutePolicy, Complete: true}
		stale := work.Lease
		stale.Epoch++
		if repo.RecordGradingRoute(ctx, stale, route) == nil {
			t.Fatal("stale route write")
		}
		if e := repo.RecordGradingRoute(ctx, work.Lease, route); e != nil {
			t.Fatal(e)
		}
		if repo.RecordGradingRoute(ctx, work.Lease, route) == nil {
			t.Fatal("route overwritten")
		}
		got, e := repo.GradingRouteRecord(ctx, teacher, work.Lease.SubmissionID)
		if e != nil || got == nil || *got != route {
			t.Fatal("route read", e)
		}
		for _, actor := range []identity.Principal{student, peer, other} {
			if _, e = repo.GradingRouteRecord(ctx, actor, work.Lease.SubmissionID); e == nil {
				t.Fatal("route disclosed outside teacher scope")
			}
		}
	})
	complete := assignments.Completion{Kind: assignments.CompleteSuccess, Payload: payload}
	repo.AssignmentHook = func(stage string, step int) error {
		if stage == "worker-complete" && step == 2 {
			return errors.New("fixture rollback")
		}
		return nil
	}
	if err = repo.Complete(ctx, work.Lease, complete); err == nil {
		t.Fatal("finish fault did not roll back")
	}
	repo.AssignmentHook = nil
	var count int
	if err = db.QueryRowContext(ctx, "SELECT COUNT(*) FROM assignment_grading_jobs WHERE grade_result IS NOT NULL").Scan(&count); err != nil || count != 0 {
		t.Fatal("grade escaped rolled-back completion")
	}
	if err = repo.Complete(ctx, work.Lease, complete); err != nil {
		t.Fatal(err)
	}
	if err = repo.Complete(ctx, work.Lease, complete); !errors.Is(err, assignments.ErrLeaseLost) {
		t.Fatal("duplicate completion was accepted")
	}
	if replay := create("after-rubric-0001"); replay != next {
		t.Fatal("completion changed original 202")
	}
	if reviewEnabled {
		var view gradereview.View
		if json.Unmarshal(request("GET", gradePath, "teacher", "", "", 200), &view) != nil ||
			view.Draft == nil || view.Draft.Total != 55 || view.Suggestion == nil || view.Suggestion.TotalScore != 100 {
			t.Fatal("late suggestion replaced the teacher's reviewed result")
		}
		const pub = `{"expected_version":2}`
		mistake := gradePath + "/publications/2/mistakes/1/correction"
		request("GET", mistake, "student", "", "", 404)
		repo.AssignmentHook = func(stage string, step int) error {
			if stage == "grade-publication" && step == 1 {
				return errors.New("fixture rollback")
			}
			return nil
		}
		post(gradePath+"/publish", "teacher", "", pub, 503)
		repo.AssignmentHook = nil
		request("GET", gradePath, "student", "", "", 404)
		published := post(gradePath+"/publish", "teacher", "", pub, 200)
		riskPath := "/api/v1/submissions/" + next.SubmissionID + "/grading-reliability"
		var risk gradereview.Reliability
		if json.Unmarshal(request("GET", riskPath, "teacher", "", "", 200), &risk) != nil || risk.PublicationVersion != 2 || !risk.AIAvailable || len(risk.Items) != 1 || risk.Items[0].AIScore != 100 || risk.Items[0].PublishedScore == nil || *risk.Items[0].PublishedScore != 55 {
			t.Fatal("GR-02 persisted suggestion/publication mismatch", risk)
		}
		request("GET", riskPath, "student", "", "", 403)
		request("GET", riskPath, "peer", "", "", 403)
		request("GET", riskPath, "other", "", "", 404)
		request("GET", riskPath+"?user_id=2", "teacher", "", "", 400)
		request("POST", riskPath, "teacher", "", "", 405)
		// A same-class teacher still does not own this assignment.
		if _, e := db.ExecContext(ctx, "INSERT INTO class_memberships(user_id,class_id) VALUES(3,1)"); e != nil {
			t.Fatal(e)
		}
		if _, e := db.ExecContext(ctx, "UPDATE sessions SET class_id=1 WHERE id=?", other.SessionID); e != nil {
			t.Fatal(e)
		}
		sameClass := other
		sameClass.ClassID = "1"
		if _, e := repo.GradingReliability(ctx, sameClass, next.SubmissionID); !errors.Is(e, identity.ErrForbidden) {
			t.Fatal("GR-02 same-class teacher accessed another teacher's summary", e)
		}
		if _, e := db.ExecContext(ctx, "UPDATE sessions SET class_id=2 WHERE id=?", other.SessionID); e != nil {
			t.Fatal(e)
		}
		if _, e := db.ExecContext(ctx, "DELETE FROM class_memberships WHERE user_id=3 AND class_id=1"); e != nil {
			t.Fatal(e)
		}
		if string(published) != string(post(gradePath+"/publish", "teacher", "", pub, 200)) {
			t.Fatal("publish replay changed the snapshot")
		}
		if skillsEnabled {
			post(explainPath, "peer", "", explainBody, 404)
			var reply teachingskills.Reply
			if json.Unmarshal(post(explainPath, "student", "", explainBody, 200), &reply) != nil ||
				reply.Kind != "explanation" || reply.Text != "反馈要求把计算过程补充完整。" {
				t.Fatal("error-explanation response mismatch")
			}
			post(explainPath, "student", "", explainBody, 429)
			if learned.Load() != 2 {
				t.Fatalf("expected two admitted teaching requests, got %d", learned.Load())
			}
			t.Log("verified real session and published-data authorization, and scoped duplicate request identifiers")
		}
		var studentView gradereview.View
		visible := request("GET", gradePath, "student", "", "", 200)
		if json.Unmarshal(visible, &studentView) != nil || studentView.Published == nil ||
			studentView.Published.Review.Total != 55 || studentView.Published.Answer != "7" ||
			studentView.Draft != nil || studentView.Suggestion != nil {
			t.Fatal("student did not receive only the human-published grade")
		}
		request("GET", mistake, "peer", "", "", 404)
		request("GET", mistake, "teacher", "", "", 403)
		request("GET", gradePath+"/publications/2/mistakes/2/correction", "student", "", "", 404)

		ws := assistant.Store{DB: db}
		queue, e := ws.FeedbackQueue(ctx, student)
		if e != nil || queue.Counts["unread"] != 1 || queue.Counts["corrections"] != 1 {
			t.Fatal("new feedback counts", queue, e)
		}
		for _, actor := range []identity.Principal{peer, other} {
			q, e := ws.FeedbackQueue(ctx, actor)
			if e != nil || len(q.Items) != 0 {
				t.Fatal("feedback crossed account/class", e)
			}
		}
		if e = ws.MarkFeedbackRead(ctx, peer, next.SubmissionID, 2); e == nil {
			t.Fatal("peer marked another student's feedback")
		}
		if e = ws.MarkFeedbackRead(ctx, teacher, next.SubmissionID, 2); !errors.Is(e, identity.ErrForbidden) {
			t.Fatal("teacher read mark accepted")
		}
		for range 2 {
			if e = ws.MarkFeedbackRead(ctx, student, next.SubmissionID, 2); e != nil {
				t.Fatal(e)
			}
		}
		queue, e = ws.FeedbackQueue(ctx, student)
		if e != nil || queue.Counts["unread"] != 0 {
			t.Fatal("read marker not durable")
		}
		ns, e := ws.Notes(ctx, student, true)
		if e != nil || len(ns) == 0 || ns[0].PublicationVersion != 2 {
			t.Fatal("published source missing", e)
		}
		if !strings.Contains(ns[0].Evidence, "评分项 0.55 / 1.00 分") {
			t.Fatal("AE-03 memory exposed internal hundredths instead of points", ns[0].Evidence)
		}
		const key = "correction-test-01"
		const first = `{"expected_version":0,"body":"3+4=7，把过程写完整。"}`
		repo.AssignmentHook = func(stage string, step int) error {
			if stage == "grade-correction" && step == 1 {
				return errors.New("fixture rollback")
			}
			return nil
		}
		request("PUT", mistake, "student", key, first, 503)
		repo.AssignmentHook = nil
		var detail gradereview.CorrectionView
		if json.Unmarshal(request("GET", mistake, "student", "", "", 200), &detail) != nil || detail.Correction != nil {
			t.Fatal("rolled-back correction remained visible")
		}
		lostReceipt, err := http.NewRequestWithContext(ctx, "PUT", site.URL+mistake, strings.NewReader(first))
		if err != nil {
			t.Fatal(err)
		}
		lostReceipt.Header.Set("Authorization", "Bearer student")
		lostReceipt.Header.Set("Content-Type", "application/json")
		lostReceipt.Header.Set("Idempotency-Key", key)
		lostReceipt.Header.Set("X-Fixture-Drop-Receipt", "1")
		lostReceipt.GetBody = nil
		lostReceipt.Close = true
		if unexpected, err := site.Client().Do(lostReceipt); err == nil {
			unexpected.Body.Close()
			t.Fatal("the connection returned a response after simulating receipt loss")
		}
		if json.Unmarshal(request("GET", mistake, "student", "", "", 200), &detail) != nil || detail.Correction == nil ||
			detail.Correction.Version != 1 || detail.Correction.Body != "3+4=7，把过程写完整。" {
			t.Fatal("saved correction could not be rediscovered after losing the connection")
		}
		saved := request("PUT", mistake, "student", key, first, 200)
		type correctionOutcome struct {
			receipt gradereview.Correction
			err     error
		}
		updates := make(chan correctionOutcome, 2)
		begin := make(chan struct{})
		for _, value := range []struct{ key, text string }{
			{"correction-test-02", "并发订正甲"}, {"correction-test-03", "并发订正乙"},
		} {
			go func() {
				<-begin
				result, err := repo.SavePublicationCorrection(ctx, student, next.SubmissionID, 2, "1", value.key,
					gradereview.CorrectionInput{ExpectedVersion: 1, Body: value.text})
				updates <- correctionOutcome{result, err}
			}()
		}
		close(begin)
		success, conflicts := 0, 0
		var winner gradereview.Correction
		for range 2 {
			result := <-updates
			if result.err == nil {
				success++
				winner = result.receipt
			} else if errors.Is(result.err, identity.ErrConflict) {
				conflicts++
			} else {
				t.Fatal(result.err)
			}
		}
		if success != 1 || conflicts != 1 || winner.Version != 2 {
			t.Fatal("a concurrent edit did not preserve the submitted version")
		}
		if string(saved) != string(request("PUT", mistake, "student", key, first, 200)) {
			t.Fatal("correction receipt replay returned the newer text")
		}
		request("PUT", mistake, "student", key, `{"expected_version":0,"body":"同键不同内容"}`, 409)
		request("PUT", mistake, "student", "correction-test-04", first, 409)
		if json.Unmarshal(request("GET", mistake, "student", "", "", 200), &detail) != nil || detail.Correction == nil ||
			*detail.Correction != winner || detail.Answer != "7" {
			t.Fatal("uncertain receipt could not be read back")
		}
		concurrentReviews := make(chan error, 2)
		reviewStart := make(chan struct{})
		for _, reason := range []string{"复核确认甲", "复核确认乙"} {
			go func() {
				<-reviewStart
				result, err := repo.SaveSubmissionReview(ctx, teacher, next.SubmissionID, gradereview.ReviewInput{
					ExpectedVersion: 2, Items: []gradereview.Score{{CriterionID: "1", Score: 100}}, Reason: reason,
				})
				if err == nil && result.Version != 3 {
					err = errors.New("concurrent review did not advance one version")
				}
				concurrentReviews <- err
			}()
		}
		close(reviewStart)
		success, conflicts = 0, 0
		for range 2 {
			if err := <-concurrentReviews; err == nil {
				success++
			} else if errors.Is(err, identity.ErrConflict) {
				conflicts++
			} else {
				t.Fatal(err)
			}
		}
		if success != 1 || conflicts != 1 {
			t.Fatal("two reviews at the same version did not serialize")
		}
		queue, e = ws.FeedbackQueue(ctx, student)
		if e != nil || queue.Counts["unread"] != 0 {
			t.Fatal("draft leaked into unread")
		}
		for _, item := range queue.Items {
			if item.ID == next.SubmissionID && item.State != "published" {
				t.Fatal("unpublished draft status leaked")
			}
		}
		post(gradePath+"/publish", "teacher", "", `{"expected_version":3}`, 200)
		queue, e = ws.FeedbackQueue(ctx, student)
		if e != nil || queue.Counts["unread"] != 1 || queue.Counts["corrections"] != 0 {
			t.Fatal("corrected publication not refreshed", e)
		}
		ns, e = ws.Notes(ctx, student, true)
		if e != nil || len(ns) != 0 {
			t.Fatal("superseded weakness resurrected", e)
		}

		request("GET", mistake, "student", "", "", 200)
		request("GET", gradePath+"/publications/3/mistakes/1/correction", "student", "", "", 404)
		t.Log("verified human priority, publication access, rollback, correction receipts and prior version continuity")
	}
	cancelled := create("cancel-graded-001")
	cancelWork := claim(cancelled.TaskID)
	post("/api/v1/tasks/"+cancelled.TaskID+"/cancel", "student", "", `{"version":2}`, 200)
	if _, err = ex.Execute(ctx, cancelWork); !errors.Is(err, assignments.ErrLeaseLost) || modelCalls.Load() != 1 {
		t.Fatal("cancelled work reached generation")
	}
	if err = repo.Complete(ctx, cancelWork.Lease, assignments.Completion{Kind: assignments.CompleteCancel}); err != nil {
		t.Fatal(err)
	}
	recovery := create("recover-graded-01")
	stopInFlight.Store(true)
	crash := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestAssignmentGradingCrashHelper$")
	crash.Env = append(os.Environ(), "ASSIGNMENT_GRADING_CRASH_GATEWAY="+gateway.URL)
	if err = crash.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = crash.Process.Kill() })
	select {
	case <-entered:
	case <-time.After(12 * time.Second):
		_ = crash.Process.Kill()
		_ = crash.Wait()
		t.Fatal("child did not reach the gateway")
	}
	if err = crash.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	if crash.Wait() == nil {
		t.Fatal("worker child was not interrupted")
	}
	if _, err = db.ExecContext(ctx, "UPDATE tasks SET lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", recovery.TaskID); err != nil {
		t.Fatal(err)
	}
	second := claim(recovery.TaskID)
	if second.Lease.Epoch != 2 {
		t.Fatal("expired task was not taken over")
	}
	if _, err = ex.Execute(ctx, second); !errors.Is(err, assignmentgrading.ErrDispatchStarted) || modelCalls.Load() != 2 {
		t.Fatalf("possible prior dispatch was repeated: %v", err)
	}
	if err = repo.Complete(ctx, second.Lease, assignments.Completion{Kind: assignments.CompleteFailure}); err != nil {
		t.Fatal(err)
	}
	var summarize string
	err = db.QueryRowContext(ctx, `SELECT CONCAT(
 (SELECT status FROM tasks WHERE id=?),':',(SELECT status FROM tasks WHERE id=?),':',
	 (SELECT status FROM tasks WHERE id=?),':',(SELECT status FROM tasks WHERE id=?),':',
	 (SELECT COUNT(*) FROM assignment_grading_jobs WHERE grade_result IS NOT NULL))`,
		old.TaskID, next.TaskID, recovery.TaskID, cancelled.TaskID).Scan(&summarize)
	if err != nil || summarize != "pending:succeeded:failed:cancelled:1" {
		t.Fatalf("bad final state %s, %v", summarize, err)
	}
	t.Log("verified trusted rubric, atomic GradeResult, stable 202, cancellation, and actual worker interruption without a repeated dispatch")
	const revision = `{"assignment_version":1,"expected_rubric_version":1,"criteria":[{"criterion_id":"1","max_score":3000,"description":"新版结果"},{"criterion_id":"2","max_score":7000,"description":"新版过程"}]}`
	request("PUT", "/api/v1/assignments/1/rubric", "student", "", revision, 403)
	request("PUT", "/api/v1/assignments/1/rubric", "other", "", revision, 404)
	request("PUT", "/api/v1/assignments/1/rubric", "", "", revision, 401)
	request("PUT", "/api/v1/assignments/1/rubric", "teacher", "", strings.Replace(revision, `"max_score":3000`, `"max_score":null`, 1), 400)
	var previousGrade []byte
	if reviewEnabled {
		previousGrade = request("GET", gradePath, "teacher", "", "", 200)
	}
	request("PUT", "/api/v1/assignments/1/rubric", "teacher", "", revision, 200)
	request("PUT", "/api/v1/assignments/1/rubric", "teacher", "", revision, 409)
	var latest assignmentgrading.RubricView
	if json.Unmarshal(request("GET", "/api/v1/assignments/1/rubric", "teacher", "", "", 200), &latest) != nil || latest.RubricVersion != 2 || len(latest.Criteria) != 2 || latest.Criteria[0].MaxScore != 3000 {
		t.Fatal("new rubric revision not persisted")
	}
	if reviewEnabled && string(previousGrade) != string(request("GET", gradePath, "teacher", "", "", 200)) {
		t.Fatal("old review/publication changed with new rubric")
	}
	newSubmission := create("rubric-version-two")
	var bound uint64
	if err = db.QueryRowContext(ctx, "SELECT rubric_version FROM assignment_grading_jobs WHERE submission_id=?", newSubmission.SubmissionID).Scan(&bound); err != nil || bound != 2 {
		t.Fatal("new submission did not bind new revision")
	}
	if reviewEnabled {
		payload := request("GET", "/api/v1/submissions/"+newSubmission.SubmissionID+"/grade", "teacher", "", "", 200)
		if !strings.Contains(string(payload), "新版过程") || strings.Contains(string(payload), "得出 7") {
			t.Fatal("review did not use submitted rubric revision")
		}
	}
	workV2 := claim(newSubmission.TaskID)
	dispatchV2, e := repo.StartGrade(ctx, workV2.Lease)
	if e != nil || dispatchV2.Snapshot.RubricVersion != 2 || len(dispatchV2.Snapshot.Criteria) != 2 {
		t.Fatal("worker lost rubric snapshot")
	}
	if err = repo.Complete(ctx, workV2.Lease, assignments.Completion{Kind: assignments.CompleteFailure}); err != nil {
		t.Fatal(err)
	}
	if err = repo.InstallAssignmentGrading(ctx); err != nil {
		t.Fatal("repeat install failed after revision")
	}
	for _, badVersion := range []uint64{0, 9007199254740992} {
		if _, err = db.ExecContext(ctx, "INSERT INTO assignment_rubrics(assignment_id,class_id,assignment_version,rubric_version,criteria) VALUES(1,1,1,?,JSON_ARRAY())", badVersion); err == nil {
			t.Fatal("invalid rubric version accepted")
		}
	}
	t.Log("rubric revisions: stale writer and unauthorized updates refused; old published grade unchanged; new review and worker use version 2")
	repo.AssignmentFilesEnabled = true
	if err = repo.InstallAssignmentFiles(ctx); err != nil {
		t.Fatal(err)
	}
	beforeCalls := modelCalls.Load()
	for i, caption := range []string{"", "请老师查看图片中的步骤"} {
		file, e := repo.SaveAssignmentFile(ctx, student, "1", 1, assignments.File{Name: fmt.Sprintf("image-%d.png", i), MediaType: "image/png", Data: []byte{1, 2, 3}, Text: ""})
		if e != nil {
			t.Fatal(e)
		}
		duplicate, e := repo.SaveAssignmentFile(ctx, student, "1", 1, assignments.File{Name: file.Name, MediaType: "image/png", Data: []byte{1, 2, 3}, Text: "retry result must not replace stored OCR"})
		if e != nil || duplicate.ID != file.ID || duplicate.Text != "" {
			t.Fatal("duplicate upload returned transient OCR instead of persisted original state")
		}
		ids := []string{file.ID}
		if caption != "" {
			known, e := repo.SaveAssignmentFile(ctx, student, "1", 1, assignments.File{Name: "known.txt", MediaType: "text/plain", Data: []byte("3+4=7"), Text: "3+4=7"})
			if e != nil {
				t.Fatal(e)
			}
			ids = append(ids, known.ID)
		}
		accepted, e := repo.SubmitAssignment(ctx, student, "1", fmt.Sprintf("manual-image-key-%d", i), assignments.SubmitInput{Answer: caption, Version: assignments.Version{Value: 1}, FileIDs: ids}, func() error { return nil })
		if e != nil {
			t.Fatal(e)
		}
		manualWork := claim(accepted.TaskID)
		if caption != "" {
			capture := &attachmentGraderProbe{}
			_, e = (assignmentgrading.Executor{Store: repo, Grader: capture}).Execute(ctx, manualWork)
			if e == nil || capture.calls != 1 || !strings.Contains(capture.answer, caption) || !strings.Contains(capture.answer, "3+4=7") || !strings.Contains(capture.answer, "未识别") {
				t.Fatal("mixed attachment did not reach model with all readable input and missing-file notice")
			}
			if e = repo.Complete(ctx, manualWork.Lease, assignments.Completion{Kind: assignments.CompleteFailure}); e != nil {
				t.Fatal(e)
			}
			continue
		}
		payload, e := ex.Execute(ctx, manualWork)
		if e != nil || string(payload) != assignmentgrading.ManualReviewReceipt || modelCalls.Load() != beforeCalls {
			t.Fatal("manual image was sent to model")
		}
		if e = repo.Complete(ctx, manualWork.Lease, assignments.Completion{Kind: assignments.CompleteSuccess, Payload: payload}); e != nil {
			t.Fatal(e)
		}
		var state string
		if e = db.QueryRowContext(ctx, "SELECT CONCAT(t.status,':',j.grade_result IS NULL,':',j.rubric_version) FROM tasks t JOIN assignment_grading_jobs j ON j.task_id=t.id WHERE t.id=?", accepted.TaskID).Scan(&state); e != nil || state != "succeeded:1:2" {
			t.Fatal("manual image fabricated a grade or lost rubric binding")
		}
		if caption != "" {
			saved, e := repo.GetSubmission(ctx, student, accepted.SubmissionID)
			if e != nil || saved.Answer != caption {
				t.Fatal("manual image caption lost")
			}
		}
		if reviewEnabled {
			body := request("GET", "/api/v1/submissions/"+accepted.SubmissionID+"/grade", "teacher", "", "", 200)
			if !strings.Contains(string(body), "新版过程") {
				t.Fatal("manual image unavailable for teacher review")
			}
		}
	}
	t.Log("empty image stays manual; mixed readable/empty files reach model with caption and missing-file notice; no fabricated score")
	t.Run("accepted long and escaped answers must not become failed jobs", func(t *testing.T) {
		a, e := repo.CreateAssignment(ctx, teacher, assignments.CreateInput{Title: "Context boundary", Description: "Show the method", Deadline: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}, func() error { return nil })
		if e != nil {
			t.Fatal(e)
		}
		defer func() {
			for _, q := range []string{
				"DELETE FROM assignment_files WHERE assignment_id=?",
				"DELETE FROM task_outbox WHERE task_id IN (SELECT t.id FROM tasks t JOIN submissions s ON s.id=t.submission_id WHERE s.assignment_id=?)",
				"DELETE FROM submission_idempotency WHERE assignment_id=?", "DELETE FROM assignment_grading_jobs WHERE assignment_id=?",
				"DELETE FROM tasks WHERE submission_id IN (SELECT id FROM submissions WHERE assignment_id=?)",
				"DELETE FROM submissions WHERE assignment_id=?", "DELETE FROM assignment_rubrics WHERE assignment_id=?", "DELETE FROM assignments WHERE id=?",
			} {
				if _, e := db.ExecContext(ctx, q, a.ID); e != nil {
					t.Error(e)
				}
			}
		}()
		criteria := []teachingskills.Criterion{{ID: "1", MaxScore: 100, Description: "Explain"}}
		if e = repo.CreateAssignmentRubric(ctx, teacher, a.ID, assignmentgrading.RubricInput{AssignmentVersion: 1, Criteria: criteria}); e != nil {
			t.Fatal(e)
		}
		for i, answer := range []string{strings.Repeat("长", 13000), strings.Repeat("<", 4000), strings.Repeat("x", 20000), "我的补充文字必须保留"} {
			input := assignments.SubmitInput{Answer: answer, Version: assignments.Version{Value: 1}}
			if i == 3 {
				f, e := repo.SaveAssignmentFile(ctx, student, a.ID, 1, assignments.File{Name: "long.txt", MediaType: "text/plain", Data: []byte("original"), Text: strings.Repeat("长", 27020)})
				if e != nil {
					t.Fatal(e)
				}
				input.FileIDs = []string{f.ID}
			}
			s, e := repo.SubmitAssignment(ctx, student, a.ID, fmt.Sprintf("context-boundary-key-%d", i), input, func() error { return nil })
			if e != nil {
				t.Fatal(e)
			}
			work := claim(s.TaskID)
			before := modelCalls.Load()
			payload, e := ex.Execute(ctx, work)
			if e != nil || string(payload) != assignmentgrading.ManualReviewReceipt || modelCalls.Load() != before {
				t.Fatal("accepted long answer failed instead of explicit manual handling without model send")
			}
			if e = repo.Complete(ctx, work.Lease, assignments.Completion{Kind: assignments.CompleteSuccess, Payload: payload}); e != nil {
				t.Fatal(e)
			}
			saved, e := repo.GetSubmission(ctx, student, s.SubmissionID)
			if e != nil || saved.Answer != answer {
				t.Fatal("long answer was truncated or lost")
			}
		}
		short, e := repo.SubmitAssignment(ctx, student, a.ID, "context-forged-manual", assignments.SubmitInput{Answer: "7", Version: assignments.Version{Value: 1}}, func() error { return nil })
		if e != nil {
			t.Fatal(e)
		}
		work := claim(short.TaskID)
		if _, e = repo.StartGrade(ctx, work.Lease); e != nil {
			t.Fatal(e)
		}
		if e = repo.Complete(ctx, work.Lease, assignments.Completion{Kind: assignments.CompleteSuccess, Payload: []byte(assignmentgrading.ManualReviewReceipt)}); e == nil {
			t.Fatal("forged manual receipt bypassed trusted snapshot")
		}
		if e = repo.Complete(ctx, work.Lease, assignments.Completion{Kind: assignments.CompleteFailure}); e != nil {
			t.Fatal(e)
		}
	})
	if reviewEnabled {
		t.Run("classroom journeys", func(t *testing.T) { testClassroomJourneys(t, ctx, db, repo, request) })
		t.Run("teaching activity", func(t *testing.T) {
			if e := repo.InstallVisualGrading(ctx); e != nil {
				t.Fatal(e)
			}
			testTeachingActivity(t, ctx, db, request)
		})
		if os.Getenv("SESSION_POLICIES_TEST") == "1" {
			t.Run("session policies", func(t *testing.T) { testSessionPolicies(t, ctx, db) })
		}
	}
}

type attachmentGraderProbe struct {
	calls  int
	answer string
}

func (p *attachmentGraderProbe) GradeTask(ctx context.Context, class, attempt string, s teachingskills.GradingSnapshot) (teachingskills.GradeResult, error) {
	p.calls++
	p.answer = s.Answer
	return teachingskills.GradeResult{}, identity.ErrUnavailable
}

func TestAssignmentGradingCrashHelper(t *testing.T) {
	target := os.Getenv("ASSIGNMENT_GRADING_CRASH_GATEWAY")
	if target == "" {
		t.Skip("child fixture only")
	}
	gateway, err := url.Parse(target)
	if err != nil || gateway.Scheme != "http" || gateway.Hostname() != "127.0.0.1" || gateway.Port() == "" ||
		gateway.User != nil || gateway.Path != "" || gateway.RawQuery != "" {
		t.Fatal("local fixture gateway required")
	}
	dsn := os.Getenv("ASSISTANT_TEST_DSN")
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.DBName != "idf_test_0" || cfg.Addr != "mysql:3306" {
		t.Fatal("isolated fixture database required")
	}
	db, err := mysqlstore.Open(dsn, "/fixtures/ca.pem", true)
	if err != nil {
		t.Fatal("isolated database unavailable")
	}
	defer db.Close()
	repo := &mysqlstore.Store{DB: db, AssignmentGrading: true}
	repo.AssignmentReceipt = repo.WriteGradeReceipt
	worker := assignments.NewWorker(repo, assignmentgrading.Executor{Store: repo,
		Grader: teachingskills.Service{Generator: assistant.NewGateway(config.Semantic{URL: target})}})
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	if err = worker.Run(ctx); err != nil {
		t.Fatal(err)
	}
}
