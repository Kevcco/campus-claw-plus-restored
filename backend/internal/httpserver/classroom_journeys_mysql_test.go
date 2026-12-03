package httpserver_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func testClassroomJourneys(t *testing.T, ctx context.Context, db *sql.DB, repo *mysqlstore.Store, request func(string, string, string, string, string, int) []byte) {
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		for _, q := range []string{"DELETE FROM publication_corrections WHERE submission_id>=10000", "DELETE FROM classroom_publication_heads WHERE submission_id>=10000", "DELETE FROM submission_publications WHERE submission_id>=10000", "DELETE FROM submissions WHERE id>=10000", "DELETE FROM assignments WHERE id>=10000", "DELETE FROM class_memberships WHERE user_id=2 AND class_id=2"} {
			exec(q)
		}
	}()
	exec("INSERT INTO class_memberships(user_id,class_id) VALUES(2,2)")
	var display assistant.DisplayContext
	json.Unmarshal(request("GET", "/api/v1/classroom/context", "teacher", "", "", 200), &display)
	if len(display.Classes) != 2 || display.Name != nil || display.Current.ID != "1" {
		t.Fatal("trusted teacher context lost memberships")
	}
	json.Unmarshal(request("GET", "/api/v1/classroom/context", "student", "", "", 200), &display)
	if len(display.Classes) != 1 || display.Current.ID != "1" {
		t.Fatal("student context disclosed another class")
	}
	for _, path := range []string{"review", "progress"} {
		request("GET", "/api/v1/classroom/"+path, "teacher", "", "", 403)
		request("GET", "/api/v1/classroom/"+path+"?student_id=4", "student", "", "", 400)
		request("GET", "/api/v1/classroom/"+path+"?page=1&page=2", "student", "", "", 400)
	}
	request("GET", "/api/v1/classroom/context?class_id=2", "student", "", "", 400)
	exec("INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES(10000,1,2,'复习边界','过程',UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,1,UTC_TIMESTAMP(3)),(10001,2,3,'隔离班级','过程',UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,1,UTC_TIMESTAMP(3))")
	publication := func(version, score int) string {
		return fmt.Sprintf(`{"original_answer":"答案","review":{"version":%d,"items":[{"criterion_id":"1","description":"过程","score":%d,"max_score":10000}],"reason":"反馈","total_score":%d,"max_total":10000}}`, version, score, score)
	}
	// Equal timestamps exercise the stable secondary ordering; unpublished rows never appear.
	for i := 0; i < 52; i++ {
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,10000,1,1,1,'答案','2026-11-28 00:00:00')", 10000+i)
		if i < 51 {
			exec("INSERT INTO submission_publications VALUES(?,2,2,?)", 10000+i, publication(2, 3000))
		}
	}
	exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(10052,10000,1,1,4,'同学答案','2026-11-28'),(10053,10001,2,1,1,'另一班','2026-11-28')")
	exec("INSERT INTO submission_publications VALUES(10052,2,2,?),(10053,2,3,?)", publication(2, 1000), publication(2, 1000))
	if e := repo.InstallGradeReview(ctx); e != nil {
		t.Fatal(e)
	}
	read := func(query string) assistant.ReviewPage {
		t.Helper()
		var p assistant.ReviewPage
		if e := json.Unmarshal(request("GET", "/api/v1/classroom/review?assignment_id=10000"+query, "student", "", "", 200), &p); e != nil {
			t.Fatal(e)
		}
		return p
	}
	start := time.Now()
	p := read("")
	if p.Total != 51 || len(p.Items) != 20 || p.Items[0].Submission != "10050" || p.Items[0].PublishedAt != nil {
		t.Fatalf("history/page boundary: %+v", p)
	}
	p = read("&page=2&page_size=50")
	if len(p.Items) != 1 || p.Items[0].Submission != "10000" {
		t.Fatal("page overlap or truncation")
	}
	p = read("&from=2026-11-28T00:00:00Z&to=2026-11-29T00:00:00Z")
	if p.Total != 51 {
		t.Fatal("inclusive start")
	}
	p = read("&from=2026-11-27T00:00:00Z&to=2026-11-28T00:00:00Z")
	if p.Total != 0 {
		t.Fatal("exclusive end")
	}
	request("GET", "/api/v1/classroom/review?assignment_id=10001", "student", "", "", 404)
	exec("INSERT INTO publication_corrections VALUES(10050,2,1,1,'已订正')")
	if p = read("&state=saved"); p.Total != 1 || p.Items[0].CorrectionVersion != 1 {
		t.Fatal("saved correction missing")
	}
	exec("INSERT INTO submission_publications VALUES(10050,3,2,?)", publication(3, 6000))
	exec("UPDATE classroom_publication_heads SET version=3,published_at='2026-11-29 00:00:00' WHERE submission_id=10050")
	if p = read("&state=saved"); p.Total != 0 {
		t.Fatal("old correction attached to new feedback")
	}
	if p = read(""); p.Items[0].Publication != 3 || p.Items[0].PublishedAt == nil {
		t.Fatal("current feedback missing")
	}
	exec("DELETE FROM submission_publications WHERE submission_id=10050 AND version=3")
	if e := repo.InstallGradeReview(ctx); e != nil {
		t.Fatal(e)
	}
	if p = read(""); p.Total != 50 {
		t.Fatal("deleted latest feedback resurrected old feedback")
	}
	var version int
	if e := db.QueryRowContext(ctx, "SELECT version FROM classroom_publication_heads WHERE submission_id=10050").Scan(&version); e != nil || version != 3 {
		t.Fatal("repeat install reset current pointer")
	}
	exec("UPDATE submission_publications SET publication=? WHERE submission_id=10049", publication(2, 10000))
	if p = read(""); p.Total != 49 {
		t.Fatal("full score remained a mistake")
	}
	var progress assistant.ProgressPage
	json.Unmarshal(request("GET", "/api/v1/classroom/progress?assignment_id=10000", "student", "", "", 200), &progress)
	if progress.Total != 50 || progress.Items[0].Score != 10000 || progress.Items[0].Maximum != 10000 || progress.Items[0].Attempt != 50 {
		t.Fatal("absolute scores or attempts incorrect")
	}
	exec("UPDATE class_memberships SET active=FALSE WHERE user_id=1 AND class_id=1")
	request("GET", "/api/v1/classroom/review", "student", "", "", 404)
	exec("UPDATE class_memberships SET active=TRUE WHERE user_id=1 AND class_id=1")
	// Large fixture uses the same current-version query, with bounded returned rows.
	for i := 11000; i < 12000; i++ {
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,10000,1,1,1,'答案','2026-11-28')", i)
		exec("INSERT INTO submission_publications VALUES(?,2,2,?)", i, publication(2, 2000))
	}
	if e := repo.InstallGradeReview(ctx); e != nil {
		t.Fatal(e)
	}
	largeStart := time.Now()
	if p = read("&page_size=50"); p.Total != 1049 || len(p.Items) != 50 {
		t.Fatal("large result not bounded")
	}
	if time.Since(largeStart) > 5*time.Second {
		t.Fatal("bounded query exceeded existing business deadline")
	}
	var plan string
	if e := db.QueryRowContext(ctx, `EXPLAIN FORMAT=JSON SELECT s.id FROM submissions s JOIN classroom_publication_heads h ON h.submission_id=s.id JOIN submission_publications p ON p.submission_id=s.id AND p.version=h.version WHERE s.student_id=1 AND s.class_id=1 AND s.assignment_id=10000 ORDER BY s.created_at DESC,s.id DESC LIMIT 50`).Scan(&plan); e != nil || !json.Valid([]byte(plan)) {
		t.Fatal("query plan unavailable")
	}
	t.Logf("1051 own submission fixture, count/filter and 50-row query %s; EXPLAIN JSON checked", time.Since(largeStart))
	t.Logf("CJ/LR: class isolation, current version, deletion, historical dates, pagination, correction and grades passed in %s", time.Since(start))
}
