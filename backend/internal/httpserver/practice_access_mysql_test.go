package httpserver_test

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

// Run against the freshly migrated base schema, before the optional classroom
// install in the same fixture. It must be able to plan the ordinary SELECT.
func testStandaloneAssignmentScope(t *testing.T, db *sql.DB) {
	ctx := context.Background()
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	scope, args, err := assignmentaccess.CompatibleScope(ctx, tx, identity.Principal{UserID: "1", ClassID: "1", Role: "student"})
	if err != nil {
		t.Fatal(err)
	}
	var count int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM assignments a WHERE "+scope, args...).Scan(&count); err != nil {
		t.Fatal(err)
	}
}

func testTargetedAssignmentAccess(t *testing.T, base assistant.Store) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: base.DB}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := base.DB.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO classes(id,stable_key,name) VALUES(28540,'practice-access-a','A'),(28541,'practice-access-b','B')")
	auth := assistantAuthFixture{}
	for i, role := range []string{"teacher", "student", "student", "student"} {
		id, class := strconv.Itoa(28550+i), "28540"
		if i == 3 {
			class = "28541"
		}
		session := fmt.Sprintf("%032x", 28550+i)
		exec("INSERT INTO users(id,username,password_hash,role) VALUES(?,?,'fixture',?)", id, "practice-access-"+id, role)
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,?)", id, class)
		exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,?,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", session, id, class, fmt.Sprintf("%064x", 28550+i))
		auth[id] = identity.Principal{UserID: id, ClassID: class, Role: role, SessionID: session, SessionVersion: 1, ExpiresAt: time.Now().UTC().Add(time.Hour).Format(assignments.Timestamp)}
	}
	for i, title := range []string{"全班练习", "定向份", "空名单"} {
		exec("INSERT INTO assignments(id,class_id,teacher_id,title,description,deadline,version,created_at) VALUES(?,28540,28550,?,'题干',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,1,UTC_TIMESTAMP(3))", 28560+i, title)
	}
	exec("INSERT INTO practice_assignments(assignment_id,class_id) VALUES(28561,28540),(28562,28540)")
	exec("INSERT INTO practice_recipients(assignment_id,class_id,student_id) VALUES(28561,28540,28551)")
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	at := httpserver.AssignmentsHandler(log, auth, &assignments.Service{Repo: repo, Limiter: assignments.NewLimiter(time.Now)}, "https://campus.test", http.NotFoundHandler())
	server := httptest.NewTLSServer(httpserver.AssignmentFilesHandler(log, auth, repo, nil, "https://campus.test", at))
	defer server.Close()
	replayID := rand.Text()
	request := func(actor, method, path, body string, want int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, server.URL+"/api/v1/"+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+actor)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", replayID)
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != want {
			t.Fatalf("%s %s as %s: %d (want %d) %s %v", method, path, actor, res.StatusCode, want, data, err)
		}
		return data
	}
	for _, c := range []struct {
		actor string
		total int
	}{{"28550", 3}, {"28551", 2}, {"28552", 1}, {"28553", 0}} {
		var page assignments.Page[assignments.Assignment]
		if err := json.Unmarshal(request(c.actor, "GET", "assignments?page_size=1", "", 200), &page); err != nil || page.Total != int64(c.total) {
			t.Fatalf("incorrect page for %s: %+v %v", c.actor, page, err)
		}
		o, err := base.Overview(ctx, auth[c.actor])
		if err != nil || o.Assignments != c.total || len(o.Activities) != c.total || o.Outstanding != c.total {
			t.Fatalf("overview %s: %+v %v", c.actor, o, err)
		}
	}
	request("28552", "GET", "assignments/28560", "", 200)
	request("28551", "GET", "assignments/28561", "", 200)
	request("28551", "GET", "assignments/28562", "", 404)
	attachment := assignments.File{Name: "work.md", MediaType: "text/markdown", Text: "# 本人草稿", Data: []byte("# 本人草稿")}
	file, err := repo.SaveAssignmentFile(ctx, auth["28551"], "28561", 1, attachment)
	if err != nil {
		t.Fatal(err)
	}
	body := `{"assignment_version":1,"answer":"复练作答"}`
	for _, actor := range []string{"28552", "28553"} {
		request(actor, "GET", "assignments/28561", "", 404)
		request(actor, "GET", "assignments/28561/submissions", "", 404)
		request(actor, "GET", "assignments/28561/files", "", 404)
		request(actor, "GET", "assignment-files/"+file.ID, "", 404)
		if _, err := repo.SaveAssignmentFile(ctx, auth[actor], "28561", 1, attachment); !errors.Is(err, identity.ErrNotFound) {
			t.Fatalf("pre-upload as %s: %v", actor, err)
		}
		if _, _, err := repo.FileTranscription(ctx, auth[actor], file.ID, "read", 0, ""); !errors.Is(err, identity.ErrNotFound) {
			t.Fatalf("transcription as %s: %v", actor, err)
		}
		request(actor, "POST", "assignments/28561/submissions", body, 404)
		if _, err := repo.CourseLink(ctx, auth[actor], "assignment", "28561", nil); !errors.Is(err, identity.ErrNotFound) {
			t.Fatalf("assistant context: %v", err)
		}
		if _, err := base.ReviewList(ctx, auth[actor], assistant.ReviewFilter{Assignment: "28561", Page: 1, Size: 20}); !errors.Is(err, identity.ErrNotFound) {
			t.Fatalf("student review filter: %v", err)
		}
	}
	var accepted assignments.Accepted
	if err := json.Unmarshal(request("28551", "POST", "assignments/28561/submissions", body, 202), &accepted); err != nil || accepted.SubmissionID == "" {
		t.Fatal(accepted, err)
	}
	request("28552", "GET", "submissions/"+accepted.SubmissionID, "", 404)
	request("28552", "GET", "tasks/"+accepted.TaskID, "", 404)
	exec("UPDATE class_memberships SET active=FALSE WHERE user_id=28551 AND class_id=28540")
	exec("INSERT INTO class_memberships(user_id,class_id) VALUES(28551,28541)")
	exec("UPDATE sessions SET class_id=28541 WHERE user_id=28551")
	moved := auth["28551"]
	moved.ClassID = "28541"
	auth["28551"] = moved
	request("28551", "POST", "assignments/28561/submissions", body, 404)
	var count int
	if err := base.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM submissions WHERE assignment_id=28561").Scan(&count); err != nil || count != 1 {
		t.Fatalf("submissions=%d: %v", count, err)
	}
}
