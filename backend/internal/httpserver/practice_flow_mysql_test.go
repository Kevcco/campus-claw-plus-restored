package httpserver_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// The parent prepared a teacher, two classmates, an outside teacher and
// versioned deductions. Its obsolete publications are deliberately retained.
func testPracticeFlow(t *testing.T, store assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := store.DB.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	count := func(q string, args ...any) int {
		t.Helper()
		var n int
		if err := store.DB.QueryRowContext(ctx, q, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	teacher, excluded, selected := auth["9720"], auth["9721"], auth["9722"]
	// Give the existing second teacher a real session in the draft's class
	// and the creator a separate active session in the other class.
	classSession := func(actor identity.Principal, class, suffix int) identity.Principal {
		t.Helper()
		actor.SessionID = fmt.Sprintf("%032x", suffix)
		actor.ClassID = fmt.Sprint(class)
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,?)", actor.UserID, class)
		exec("INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,?,1,1,UNHEX(?),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", actor.SessionID, actor.UserID, class, fmt.Sprintf("%064x", suffix))
		return actor
	}
	peerTeacher := classSession(auth["9723"], 9710, 32001)
	switchedTeacher := classSession(teacher, 9711, 32002)
	exec(`INSERT INTO student_review_rechecks(user_id,class_id,submission_id,publication_version,criterion_id,request_id,question,reference_answer,review_rule,student_answer,evidence,feedback,next_step,state,result,generation_attempt,deadline_at)
		VALUES(9722,9710,9781,2,1,REPEAT('a',32),'自主题','参考解','步骤','个人作答','依据','个人反馈','再试一次','reviewed','needs_practice',REPEAT('b',32),UTC_TIMESTAMP(3))`)
	// Read actual rows, including answers, original grading and version fields.
	// A changed value, an extra autonomous attempt or a deleted row all differ.
	recordSnapshot := func(query string) [][]string {
		t.Helper()
		rows, err := store.DB.QueryContext(ctx, query)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		cols, err := rows.Columns()
		if err != nil {
			t.Fatal(err)
		}
		var result [][]string
		for rows.Next() {
			values := make([]sql.NullString, len(cols))
			args := make([]any, len(cols))
			for i := range values {
				args[i] = &values[i]
			}
			if err = rows.Scan(args...); err != nil {
				t.Fatal(err)
			}
			row := make([]string, len(cols))
			for i, v := range values {
				if v.Valid {
					row[i] = "value:" + v.String
				} else {
					row[i] = "null"
				}
			}
			result = append(result, row)
		}
		if err = rows.Err(); err != nil {
			t.Fatal(err)
		}
		if len(result) == 0 {
			t.Fatal("baseline missing", query)
		}
		return result
	}
	const originalGrade = "SELECT * FROM submission_publications WHERE submission_id=9781 ORDER BY version"
	const originalRechecks = "SELECT * FROM student_review_rechecks WHERE user_id=9722 AND class_id=9710 ORDER BY id"
	gradeBefore, rechecksBefore := recordSnapshot(originalGrade), recordSnapshot(originalRechecks)
	exec("INSERT INTO learning_criterion_topics VALUES(9770,9710,1,1,2,'分数')")
	// Enough additional eligible students to require pagination, each behind a
	// real submission/publication. This class also has the same topic in Chinese.
	exec("INSERT INTO learning_criterion_topics VALUES(9771,9710,1,1,1,'分数')")
	for i := 0; i < 20; i++ {
		userID, subID := 20000+i, 29000+i
		exec("INSERT INTO users(id,username,password_hash,role) VALUES(?,?,'fixture','student')", userID, fmt.Sprintf("practice-%d", i))
		exec("INSERT INTO class_memberships(user_id,class_id) VALUES(?,9710)", userID)
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,9770,9710,1,?,'test',UTC_TIMESTAMP(3))", subID, userID)
		exec("INSERT INTO submission_publications(submission_id,version,teacher_id,publication) SELECT ?,version,teacher_id,publication FROM submission_publications WHERE submission_id=9781 AND version=2", subID)
		exec("INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(?,2,UTC_TIMESTAMP(3))", subID)
	}
	if err := store.Install(ctx); err != nil {
		t.Fatal("repeat installation", err)
	}
	a, err := store.PracticeCandidates(ctx, teacher, "数学", "分数", "7", "", 1)
	if err != nil || len(a.Items) != 20 || a.Total != 21 || a.Items[0].StudentID != "9722" || len(a.Items[0].Sources) != 2 {
		t.Fatal(a, err)
	}
	b, err := store.PracticeCandidates(ctx, teacher, "数学", "分数", "7", a.AsOf, 2)
	if err != nil || len(b.Items) != 1 || b.Items[0].StudentID != "20019" {
		t.Fatal(b, err)
	}
	if _, err = store.PracticeCandidates(ctx, selected, "数学", "分数", "7", "", 1); !errors.Is(err, identity.ErrForbidden) {
		t.Fatal(err)
	}
	other, err := store.PracticeCandidates(ctx, teacher, "语文", "分数", "30", a.AsOf, 1)
	if err != nil || other.Total > 1 {
		t.Fatal("cross-subject candidates", other, err)
	}
	in := assistant.PracticeDraftInput{Subject: "数学", Topic: "分数", Days: "7", AsOf: a.AsOf, Title: "复练事务验证"}
	v, err := store.SavePracticeDraft(ctx, teacher, "", in)
	if err != nil {
		t.Fatal(err)
	}
	key := "target-practice-test-01"
	pub := func() (assistant.PracticePublished, error) {
		return store.PublishPractice(ctx, teacher, v.ID, key, v.Version)
	}
	if _, err = pub(); !errors.Is(err, identity.ErrInvalid) {
		t.Fatal("empty draft published", err)
	}
	if _, err = store.PracticeDraft(ctx, auth["9723"], v.ID); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("outside teacher", err)
	}
	for _, actor := range []identity.Principal{peerTeacher, switchedTeacher} {
		if _, err = store.PracticeDraft(ctx, actor, v.ID); !errors.Is(err, identity.ErrNotFound) {
			t.Fatal("private draft read", actor.UserID, actor.ClassID, err)
		}
		if _, err = store.PracticeDrafts(ctx, actor, 1); err != nil {
			t.Fatal("expected valid teacher session", err)
		}
		edit := in
		edit.ExpectedVersion = v.Version
		if _, err = store.SavePracticeDraft(ctx, actor, v.ID, edit); !errors.Is(err, identity.ErrNotFound) {
			t.Fatal("private draft write", err)
		}
		if _, err = store.PublishPractice(ctx, actor, v.ID, key, v.Version); !errors.Is(err, identity.ErrNotFound) {
			t.Fatal("private draft publish", err)
		}
	}
	in.ExpectedVersion = v.Version
	in.Students = []assistant.PracticeStudent{a.Items[0]}
	in.Questions = []assistant.PracticeQuestion{{Text: "写出\n计算过程。", Criterion: "正确通分", MaxScore: 65}, {Text: "用图说明分母含义。", Criterion: "图形与分数一致", MaxScore: 35}}
	in.Deadline = time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	for _, kind := range []string{"expired", "missing criterion"} {
		invalid := in
		invalid.Questions = append([]assistant.PracticeQuestion(nil), in.Questions...)
		if kind == "expired" {
			invalid.Deadline = time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
		} else {
			invalid.Questions[1].Criterion = ""
		}
		invalid.ExpectedVersion = v.Version
		v, err = store.SavePracticeDraft(ctx, teacher, v.ID, invalid)
		if err != nil {
			t.Fatal("editable partial draft", kind, err)
		}
		if _, err = pub(); !errors.Is(err, identity.ErrInvalid) {
			t.Fatal("invalid publish", kind, err)
		}
		if count("SELECT COUNT(*) FROM assignments WHERE title=? AND class_id=9710", in.Title) != 0 {
			t.Fatal("invalid draft produced an assignment", kind)
		}
	}
	in.ExpectedVersion = v.Version
	v, err = store.SavePracticeDraft(ctx, teacher, v.ID, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.SavePracticeDraft(ctx, teacher, v.ID, in); !errors.Is(err, identity.ErrConflict) {
		t.Fatal("stale edit", err)
	}
	if copy, err := store.PracticeDraft(ctx, teacher, v.ID); err != nil || copy.Version != v.Version || copy.Questions[0].Text != in.Questions[0].Text {
		t.Fatal(copy, err)
	}
	exec("UPDATE class_memberships SET active=0 WHERE class_id=9710 AND user_id=9722")
	var selection *assistant.PracticeSelectionConflict
	if _, err = pub(); !errors.As(err, &selection) || !errors.Is(err, identity.ErrConflict) || len(selection.StudentIDs) != 1 || selection.StudentIDs[0] != "9722" {
		t.Fatal("inactive target", err)
	}
	exec("UPDATE class_memberships SET active=1 WHERE class_id=9710 AND user_id=9722")
	exec("UPDATE learning_criterion_topics SET topic='改标' WHERE assignment_id=9770 AND rubric_version=1 AND criterion_id=2")
	if _, err = pub(); !errors.Is(err, identity.ErrConflict) {
		t.Fatal("changed topic", err)
	}
	exec("UPDATE learning_criterion_topics SET topic='分数' WHERE assignment_id=9770 AND rubric_version=1 AND criterion_id=2")
	// Each fault is confined to this disposable database; check persisted rows
	// after the transaction returns, not just the error returned to the caller.
	for _, table := range []string{"assignments", "practice_assignments", "assignment_rubrics", "learning_assignment_subjects", "learning_criterion_topics", "practice_recipients", "practice_origins"} {
		exec("ALTER TABLE " + table + " ADD COLUMN practice_test_sentinel INT NOT NULL")
		_, e := pub()
		exec("ALTER TABLE " + table + " DROP COLUMN practice_test_sentinel")
		if e == nil || count("SELECT COUNT(*) FROM assignments WHERE title=? AND class_id=9710", in.Title) != 0 || count("SELECT COUNT(*) FROM practice_drafts WHERE id=? AND assignment_id IS NULL", v.ID) != 1 {
			t.Fatalf("partial write after injected %s failure: %v", table, e)
		}
	}
	type result struct {
		a assistant.PracticePublished
		e error
	}
	out := make(chan result, 2)
	for i := 0; i < 2; i++ {
		go func() { r, e := pub(); out <- result{r, e} }()
	}
	one, two := <-out, <-out
	if one.e != nil || two.e != nil || one.a.AssignmentID != two.a.AssignmentID {
		t.Fatal(one, two)
	}
	id := one.a.AssignmentID
	if count("SELECT COUNT(*) FROM practice_origins WHERE assignment_id=?", id) != 2 || count("SELECT COUNT(*) FROM practice_recipients WHERE assignment_id=?", id) != 1 || count("SELECT COUNT(*) FROM assignment_rubrics WHERE assignment_id=?", id) != 1 {
		t.Fatal("publication multiplicity")
	}
	var raw []byte
	var assignmentText string
	if err = store.DB.QueryRowContext(ctx, `SELECT r.criteria,a.description FROM assignment_rubrics r JOIN assignments a ON a.id=r.assignment_id AND a.class_id=r.class_id
	WHERE a.id=? AND a.class_id=9710 AND r.assignment_version=a.version AND r.rubric_version=1`, id).Scan(&raw, &assignmentText); err != nil {
		t.Fatal(err)
	}
	var saved []struct {
		ID          string `json:"criterion_id"`
		Description string `json:"description"`
		MaxScore    int    `json:"max_score"`
	}
	if err = json.Unmarshal(raw, &saved); err != nil || len(saved) != 2 {
		t.Fatal("rubric decode", string(raw), err)
	}
	for i, q := range in.Questions {
		if saved[i].ID != fmt.Sprint(i+1) || saved[i].Description != q.Criterion || saved[i].MaxScore != q.MaxScore {
			t.Fatalf("criterion %d did not match reviewed question", i+1)
		}
	}
	if assignmentText != "1. "+in.Questions[0].Text+"\n\n2. "+in.Questions[1].Text {
		t.Fatal("published questions reordered or changed", assignmentText)
	}
	if _, err = store.PublishPractice(ctx, teacher, v.ID, key, v.Version+1); !errors.Is(err, identity.ErrConflict) {
		t.Fatal("changed replay", err)
	}
	for _, actor := range []identity.Principal{excluded, auth["9723"]} {
		if _, err = store.PracticeAssignment(ctx, actor, id); !errors.Is(err, identity.ErrNotFound) {
			t.Fatal("unexpected visibility", err)
		}
	}
	check := func(state string, submissions int, available bool) {
		t.Helper()
		for _, actor := range []identity.Principal{teacher, selected} {
			p, e := store.PracticeAssignment(ctx, actor, id)
			if e != nil || len(p.Students) != 1 || p.Students[0].State != state || len(p.Students[0].Submissions) != submissions || len(p.Students[0].Sources) != 2 || p.Students[0].Sources[0].Available != available {
				t.Fatal("progress", p, e)
			}
		}
	}
	check("pending", 0, true)
	if links, e := store.PracticeFrom(ctx, selected, "9781", 2, "1"); e != nil || len(links.Items) != 1 || links.Items[0].AssignmentID != id {
		t.Fatal(links, e)
	}
	for i := 0; i < 2; i++ {
		exec("INSERT INTO submissions(id,assignment_id,class_id,assignment_version,student_id,answer,created_at) VALUES(?,?,9710,1,9722,'复练作答',UTC_TIMESTAMP(3))", 30000+i, id)
	}
	check("submitted", 2, true)
	exec("INSERT INTO submission_publications(submission_id,version,teacher_id,publication) SELECT 30000,2,teacher_id,publication FROM submission_publications WHERE submission_id=9781 AND version=2")
	exec("INSERT INTO classroom_publication_heads(submission_id,version,published_at) VALUES(30000,2,UTC_TIMESTAMP(3))")
	check("published", 2, true)
	if !reflect.DeepEqual(gradeBefore, recordSnapshot(originalGrade)) {
		t.Fatal("original published grade changed after assigned practice")
	}
	if !reflect.DeepEqual(rechecksBefore, recordSnapshot(originalRechecks)) {
		t.Fatal("private autonomous recheck changed after assigned practice")
	}
	exec("DELETE FROM submission_publications WHERE submission_id IN (9781,30000) AND version=2")
	check("submitted", 2, false)
	if _, err = store.PracticeFrom(ctx, selected, "9781", 2, "1"); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("withdrawn source", err)
	}
}
