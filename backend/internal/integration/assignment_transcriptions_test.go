//go:build integration

package integration

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

type transcriberFixture struct {
	calls atomic.Int32
	fail  error
	done  bool
}

func (g *transcriberFixture) Open(context.Context, assistant.Input) (assistant.Stream, error) {
	g.calls.Add(1)
	g.done = false
	return g, nil
}
func (g *transcriberFixture) Next(context.Context) (assistant.Event, error) {
	if g.fail != nil {
		return assistant.Event{}, g.fail
	}
	if g.done {
		return assistant.Event{Kind: "done"}, nil
	}
	g.done = true
	return assistant.Event{Kind: "token", Text: `{"readable":true,"text":"1+1=3","reason":""}`}, nil
}
func (g *transcriberFixture) Close() error { return nil }

func TestVI04TranscriptionTransactionsAndHTTP(t *testing.T) {
	f := atBusinessSetup(t, 70)
	ctx := context.Background()
	admin := &mysqlstore.Store{DB: f.db}
	if e := admin.InstallAssignmentFiles(ctx); e != nil {
		t.Fatal(e)
	}
	if e := admin.InstallAssignmentTranscriptions(ctx); e != nil {
		t.Fatal(e)
	}
	if e := admin.InstallAssignmentTranscriptions(ctx); e != nil {
		t.Fatal("idempotent install", e)
	}
	f.repo.AssignmentFilesEnabled = true
	f.repo.AssignmentTranscriptionsEnabled = true
	a := f.create(t, "VI-04 isolated upload")
	p := f.users["student-a"].Body.Principal
	create := func(name string) assignments.File {
		file, e := f.repo.SaveAssignmentFile(ctx, p, a.ID, 1, assignments.File{Name: name + ".png", MediaType: "image/png", Data: []byte("private-original-" + name), Text: "old OCR must be replaced"})
		if e != nil {
			t.Fatal(e)
		}
		return file
	}
	file := create("concurrent")
	t.Run("one-durable-attempt-and-private-ownership", func(t *testing.T) {
		var wg sync.WaitGroup
		var claims atomic.Int32
		for i := 0; i < 4; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, claimed, e := f.repo.FileTranscription(ctx, p, file.ID, "start", 0, "")
				if e != nil {
					t.Error(e)
				}
				if claimed {
					claims.Add(1)
				}
			}()
		}
		wg.Wait()
		if claims.Load() != 1 {
			t.Fatal("duplicate paid admission", claims.Load())
		}
		fresh := &mysqlstore.Store{DB: f.app, AssignmentTranscriptionsEnabled: true}
		row, claimed, e := fresh.FileTranscription(ctx, p, file.ID, "start", 0, "")
		if e != nil || claimed || row.State != "running" {
			t.Fatal("restart must read existing attempt", e)
		}
		for _, user := range []string{"student-a2", "student-b", "teacher-a", "teacher-b"} {
			if _, _, e = fresh.FileTranscription(ctx, f.users[user].Body.Principal, file.ID, "read", 0, ""); !errors.Is(e, identity.ErrNotFound) {
				t.Fatal("private draft visible", user, e)
			}
		}
		if _, _, e = fresh.FileTranscription(ctx, f.users["teacher-a"].Body.Principal, file.ID, "edit", 1, "x"); !errors.Is(e, identity.ErrForbidden) {
			t.Fatal("teacher edit allowed")
		}
		if _, e = f.repo.SubmitAssignment(ctx, p, a.ID, strings.Repeat("a", 16), assignments.SubmitInput{Answer: "", Version: assignments.Version{Value: 1}, FileIDs: []string{file.ID}}, func() error { return nil }); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("submit during recognition", e)
		}
		if _, _, e = f.repo.FileTranscription(ctx, p, file.ID, "edit", 1, "x"); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("edit during recognition", e)
		}
		if e = f.repo.FinishFileTranscription(ctx, p, file.ID, row.Attempt, "succeeded", "1+1=3", ""); e != nil {
			t.Fatal(e)
		}
		row, _, e = f.repo.FileTranscription(ctx, p, file.ID, "edit", 2, "1+1=2\n学生修改")
		if e != nil || row.ModelText != "1+1=3" || row.Version != 3 {
			t.Fatal("separate model/student versions", e)
		}
		if _, _, e = f.repo.FileTranscription(ctx, p, file.ID, "edit", 2, "stale"); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("stale overwrite", e)
		}
		accepted, e := f.repo.SubmitAssignment(ctx, p, a.ID, strings.Repeat("b", 16), assignments.SubmitInput{Version: assignments.Version{Value: 1}, FileIDs: []string{file.ID}}, func() error { return nil })
		if e != nil {
			t.Fatal(e)
		}
		var answer string
		if e = f.db.QueryRowContext(ctx, "SELECT answer FROM submissions WHERE id=?", accepted.SubmissionID).Scan(&answer); e != nil || !strings.Contains(answer, "学生修改") {
			t.Fatal("submitted edited answer", e)
		}
		if _, _, e = f.repo.FileTranscription(ctx, p, file.ID, "edit", 3, "late"); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("submitted edit allowed")
		}
		if e = f.repo.FinishFileTranscription(ctx, p, file.ID, row.Attempt, "succeeded", "late", ""); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("late model overwrite")
		}
		teacher, _, e := f.repo.FileTranscription(ctx, f.users["teacher-a"].Body.Principal, file.ID, "read", 0, "")
		if e != nil || teacher.Text != row.Text || teacher.Editable {
			t.Fatal("teacher read final", e)
		}
		original, e := f.repo.AssignmentFile(ctx, p, file.ID, false)
		if e != nil || string(original.Data) != "private-original-concurrent" {
			t.Fatal("original changed")
		}
	})
	t.Run("stale-interruption-revocation-and-removal", func(t *testing.T) {
		file := create("interrupted")
		row, _, e := f.repo.FileTranscription(ctx, p, file.ID, "start", 0, "")
		if e != nil {
			t.Fatal(e)
		}
		if _, e = f.db.ExecContext(ctx, "UPDATE class_memberships SET active=0 WHERE user_id=? AND class_id=?", p.UserID, p.ClassID); e != nil {
			t.Fatal(e)
		}
		_, _, e = f.repo.FileTranscription(ctx, p, file.ID, "authorize", 0, "")
		if !errors.Is(e, identity.ErrUnauthenticated) {
			t.Fatal("revoked send", e)
		}
		if _, e = f.db.ExecContext(ctx, "UPDATE class_memberships SET active=1 WHERE user_id=? AND class_id=?", p.UserID, p.ClassID); e != nil {
			t.Fatal(e)
		}
		if _, e = f.db.ExecContext(ctx, "UPDATE assignment_file_transcriptions SET started_at=UTC_TIMESTAMP(3)-INTERVAL 91 SECOND WHERE file_id=?", file.ID); e != nil {
			t.Fatal(e)
		}
		stale, claimed, e := f.repo.FileTranscription(ctx, p, file.ID, "start", 0, "")
		if e != nil || claimed || stale.State != "failed" || stale.Reason != "interrupted" {
			t.Fatal("stale must not resend", e)
		}
		if _, _, e = f.repo.FileTranscription(ctx, p, file.ID, "edit", 1, "manual"); e != nil {
			t.Fatal(e)
		}
		if e = f.repo.FinishFileTranscription(ctx, p, file.ID, row.Attempt, "succeeded", "late", ""); !errors.Is(e, identity.ErrConflict) {
			t.Fatal("late response replaced edit")
		}
		if _, e = f.repo.AssignmentFile(ctx, p, file.ID, true); e != nil {
			t.Fatal("cascade remove", e)
		}
		var n int
		if e = f.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM assignment_file_transcriptions WHERE file_id=?", file.ID).Scan(&n); e != nil || n != 0 {
			t.Fatal("orphan transcription")
		}
	})
	generator := &transcriberFixture{}
	workspace := &httpserver.Workspace{Transcriber: generator, VisualRender: func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
		return []assistant.VisionPage{{FileID: strings.Repeat("1", 32), Page: 1}}, nil
	}}
	server := httptest.NewTLSServer(httpserver.AssignmentTranscriptionsHandler(slog.New(slog.NewJSONHandler(io.Discard, nil)), f.auth, f.repo, workspace, "https://campus.test", f.server.Config.Handler))
	defer server.Close()
	old := f.server
	f.server = server
	defer func() { f.server = old }()
	t.Run("http-cache-invalid-input-and-interrupted-model", func(t *testing.T) {
		file := create("http")
		path := "/api/v1/assignment-files/" + file.ID + "/transcription"
		f.call(t, "POST", path, "student-a2", "", []byte(`{}`), 404)
		f.call(t, "POST", path, "student-a", "", []byte(`{"retry":true}`), 400)
		raw, _ := f.call(t, "POST", path, "student-a", "", []byte(`{}`), 200)
		var row mysqlstore.FileTranscription
		if json.Unmarshal(raw, &row) != nil || row.Text != "1+1=3" || row.State != "succeeded" {
			t.Fatal("HTTP result")
		}
		f.call(t, "POST", path, "student-a", "", []byte(`{}`), 200)
		f.call(t, "GET", path, "student-a", "", nil, 200)
		if generator.calls.Load() != 1 {
			t.Fatal("duplicate model request")
		}
		file = create("timeout")
		generator.fail = context.DeadlineExceeded
		raw, _ = f.call(t, "POST", "/api/v1/assignment-files/"+file.ID+"/transcription", "student-a", "", []byte(`{}`), 200)
		if json.Unmarshal(raw, &row) != nil || row.State != "failed" || row.Reason != "timeout" || row.Text != "" {
			t.Fatal("failure reported as text")
		}
	})
}
