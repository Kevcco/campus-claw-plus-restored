package httpserver_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"strings"
	"testing"
	"time"
)

func testTeachingActivity(t *testing.T, ctx context.Context, db *sql.DB, request func(string, string, string, string, string, int) []byte) {
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	read := func(query string) assistant.TeachingActivity {
		t.Helper()
		var v assistant.TeachingActivity
		if e := json.Unmarshal(request("GET", "/api/v1/classroom/activity"+query, "teacher", "", "", 200), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	principal := identity.Principal{UserID: "2", ClassID: "1", Role: "teacher", SessionID: strings.Repeat("2", 32), SessionVersion: 1, ExpiresAt: time.Now().Add(time.Hour).UTC().Format(time.RFC3339Nano)}
	if _, err := (assistant.Store{DB: db}).TeachingActivity(ctx, principal, assistant.ActivityFilter{Days: 7, Kind: "all", State: "all", Page: 1, Size: 20}); err != nil {
		t.Fatal("activity query", err)
	}
	base := read("")
	base30 := read("?days=30")
	defer func() {
		for _, q := range []string{"DELETE FROM personal_model_attempts WHERE model='ta-fixture'", "DELETE FROM assignment_visual_reports WHERE task_id BETWEEN 20000 AND 20003", "DELETE FROM assignment_visual_jobs WHERE task_id BETWEEN 20000 AND 20003", "DELETE FROM assignment_grading_jobs WHERE task_id BETWEEN 20000 AND 20003", "DELETE FROM tasks WHERE id BETWEEN 20000 AND 20003", "DELETE FROM submissions WHERE id BETWEEN 20000 AND 20003", "DELETE FROM assignment_rubrics WHERE assignment_id=20000", "DELETE FROM assignments WHERE id BETWEEN 20000 AND 20003"} {
			exec(q)
		}
	}()
	exec("INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES (20000,1,2,'活动测试','题目',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3)-INTERVAL 2 MINUTE),(20001,1,3,'同班另一教师','题目',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3)-INTERVAL 2 MINUTE),(20002,1,2,'窗口外','题目',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3)-INTERVAL 31 DAY),(20003,1,2,'三十天内','题目',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3)-INTERVAL 10 DAY)")
	exec(`INSERT INTO assignment_rubrics VALUES(20000,1,1,1,'[{"criterion_id":"1","description":"过程","max_score":100}]')`)
	for i, state := range []string{"succeeded", "failed", "failed", "running"} {
		id := 20000 + i
		attempt := fmt.Sprintf("%032d", id)
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,20000,1,1,1,'答案',UTC_TIMESTAMP(3)-INTERVAL 2 MINUTE)", id)
		exec("INSERT INTO tasks(id,submission_id,status,attempt,execution_epoch,version,cancel_requested,created_at,updated_at) VALUES(?,?,?,1,1,1,0,UTC_TIMESTAMP(3)-INTERVAL 2 MINUTE,UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE)", id, id, state)
		var result any
		if i == 0 {
			result = `{"items":[],"total_score":0,"max_total":100}`
		}
		exec("INSERT INTO assignment_grading_jobs VALUES(?,?,20000,1,1,1,1,?,1,?)", id, id, attempt, result)
		if i == 0 {
			exec("INSERT INTO assignment_visual_jobs VALUES(?,'vision')", id)
			exec(`INSERT INTO assignment_visual_reports VALUES(?,'{"usage":{"input_tokens":100,"output_tokens":20}}')`, id)
		}
		if i == 1 {
			exec("INSERT INTO personal_model_attempts(user_id,attempt_id,purpose,config_version,model,operation,state,input_tokens) VALUES(2,?,'chat',1,'ta-fixture','grading','failed',5)", attempt)
		}
	}
	// A private personal chat must not enter either counts or detail rows.
	exec("INSERT INTO personal_model_attempts(user_id,attempt_id,purpose,config_version,model,operation,state,input_tokens,output_tokens) VALUES(2,REPEAT('f',32),'chat',1,'ta-fixture','personal-tutor','completed',99999,99999)")
	v := read("")
	a, b := v.Counts, base.Counts
	if a.Assignments-b.Assignments != 1 || a.Submissions-b.Submissions != 4 || a.Attempts-b.Attempts != 4 || a.Succeeded-b.Succeeded != 1 || a.Failed-b.Failed != 1 || a.Unknown-b.Unknown != 1 || a.Running-b.Running != 1 || a.Ended-b.Ended != 3 || a.Input-b.Input != 105 || a.Output-b.Output != 20 || a.MissingUsage-b.MissingUsage != 3 || v.Total-base.Total != 9 {
		t.Fatalf("counts mismatch: before=%+v after=%+v", base, v)
	}
	if recent := read("?days=30"); recent.Counts.Assignments-base30.Counts.Assignments != 2 {
		t.Fatal("30 day window mismatch")
	}
	seen := map[string]bool{}
	for page := 1; page <= int((v.Total+1)/2); page++ {
		p := read(fmt.Sprintf("?page=%d&page_size=2", page))
		if p.Total != v.Total {
			t.Fatal("count/detail drift")
		}
		for _, r := range p.Items {
			if r.Kind == "grading" && r.ID >= "20000" && r.ID <= "20003" {
				if seen[r.ID] {
					t.Fatal("duplicate page row")
				}
				seen[r.ID] = true
			}
			if r.Title == "同班另一教师" || r.Title == "窗口外" {
				t.Fatal("scope leak")
			}
			if r.Duration != nil {
				t.Fatal("invented duration")
			}
		}
	}
	if len(seen) != 4 {
		t.Fatal("attempt detail missing", seen)
	}
	for _, role := range []string{"student", "peer"} {
		request("GET", "/api/v1/classroom/activity", role, "", "", 403)
	}
	for _, q := range []string{"?class_id=2", "?user_id=3", "?days=7&days=30", "?page_size=51", "?kind=chat"} {
		request("GET", "/api/v1/classroom/activity"+q, "teacher", "", "", 400)
	}
	request("POST", "/api/v1/classroom/activity", "teacher", "", "", 405)
	exec("UPDATE class_memberships SET active=FALSE WHERE user_id=2 AND class_id=1")
	request("GET", "/api/v1/classroom/activity", "teacher", "", "", 404)
	exec("UPDATE class_memberships SET active=TRUE WHERE user_id=2 AND class_id=1")
}
