package httpserver_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
)

func testAssignmentFiles(t *testing.T, base assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: base.DB, AssignmentFilesEnabled: true}
	if err := repo.InstallAssignmentFiles(ctx); err != nil {
		t.Fatal(err)
	}
	for k, p := range auth {
		p.ExpiresAt = time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)
		auth[k] = p
	}
	for _, q := range []string{
		"INSERT INTO users(id,username,password_hash,role) VALUES (4,'file-peer','fixture','student')",
		"INSERT INTO class_memberships(user_id,class_id) VALUES(4,1)",
		"INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(REPEAT('5',32),4,1,1,1,UNHEX(REPEAT('05',32)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)",
	} {
		if _, err := base.DB.ExecContext(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	auth["file-peer"] = identity.Principal{UserID: "4", ClassID: "1", Role: "student", SessionID: strings.Repeat("5", 32), SessionVersion: 1, ExpiresAt: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}
	create := func() assignments.Assignment {
		a, e := repo.CreateAssignment(ctx, auth["class-teacher"], assignments.CreateInput{Title: "文件作业", Description: "写出过程", Deadline: time.Now().Add(time.Hour).UTC().Format(assignments.Timestamp)}, func() error { return nil })
		if e != nil {
			t.Fatal(e)
		}
		return a
	}
	a, other := create(), create()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := httpserver.AssignmentsHandler(logger, auth, &assignments.Service{Repo: repo, Limiter: assignments.NewLimiter(time.Now)}, "https://campus.test", http.NotFoundHandler())
	workspace := &httpserver.Workspace{}
	h = httpserver.AssignmentFilesHandler(logger, auth, repo, workspace, "https://campus.test", h)
	server := httptest.NewTLSServer(h)
	defer server.Close()
	call := func(actor, method, path string, value any, key string, want int) []byte {
		t.Helper()
		var body []byte
		if value != nil {
			body, _ = json.Marshal(value)
		}
		r, _ := http.NewRequest(method, server.URL+path, strings.NewReader(string(body)))
		r.Header.Set("Content-Type", "application/json")
		if actor != "" {
			r.Header.Set("Authorization", "Bearer "+actor)
		}
		if key != "" {
			r.Header.Set("Idempotency-Key", key)
		}
		res, e := server.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d want %d", method, path, res.StatusCode, want)
		}
		return b
	}
	uploadPath := "/api/v1/assignments/" + a.ID + "/files"
	t.Run("file byte text encoding and format boundaries", func(t *testing.T) {
		var pngBytes bytes.Buffer
		if e := png.Encode(&pngBytes, image.NewRGBA(image.Rect(0, 0, 2, 2))); e != nil {
			t.Fatal(e)
		}
		exact := append(pngBytes.Bytes(), make([]byte, (4<<20)-pngBytes.Len())...)
		cases := []struct {
			name string
			data []byte
			want int
			text string
		}{
			{"utf16le.txt", []byte{255, 254, 0x54, 0x7b, 0x48, 0x68, 13, 0, 10, 0, 52, 0, 50, 0}, 200, "答案\r\n42"},
			{"utf16be.txt", []byte{254, 255, 0, 52, 0, 50}, 200, "42"},
			{"surrogate-pair.txt", []byte{255, 254, 0x3d, 0xd8, 0, 0xde}, 200, "😀"},
			{"utf16-nul.txt", []byte{255, 254, 0, 0}, 400, ""},
			{"utf8-bom.txt", append([]byte{239, 187, 191}, []byte("42")...), 200, "42"},
			{"one.txt", []byte("1"), 200, "1"},
			{strings.Repeat("界", 156) + ".txt", []byte("1"), 200, "1"},
			{strings.Repeat("界", 157) + ".txt", []byte("1"), 400, ""},
			{"maximum.txt", []byte(strings.Repeat("a", 100000)), 200, strings.Repeat("a", 100000)},
			{"over-text.txt", []byte(strings.Repeat("a", 100001)), 400, ""},
			{"exact-size.PNG", exact, 200, ""},
			{"over-size.png", append(bytes.Clone(exact), 0), 400, ""},
			{"empty.txt", nil, 400, ""},
			{"blank.txt", []byte(" \r\n\t"), 400, ""},
			{"zero.txt", []byte{'a', 0, 'b'}, 400, ""},
			{"odd-utf16.txt", []byte{255, 254, 52}, 400, ""},
			{"bad-surrogate.txt", []byte{255, 254, 0, 216}, 400, ""},
			{"pretend.docx", []byte("PKbroken"), 400, ""},
			{"pretend.pdf", []byte("not a PDF"), 400, ""},
			{"unsupported.exe", []byte("42"), 400, ""},
		}
		for _, c := range cases {
			t.Run(c.name, func(t *testing.T) {
				p := map[string]any{"name": c.name, "data": base64.StdEncoding.EncodeToString(c.data), "assignment_version": a.Version}
				b := call("peer", "POST", uploadPath, p, "", c.want)
				if c.want == 200 {
					var got assignments.File
					if json.Unmarshal(b, &got) != nil || got.Text != c.text {
						t.Fatal("decoded text changed")
					}
					call("peer", "POST", "/api/v1/assignment-files/"+got.ID+"/remove", map[string]any{}, "", 200)
				}
			})
		}
	})
	original := "完整答案\n保留换行与中文。"
	payload := func(name string) map[string]any {
		return map[string]any{"name": name, "data": base64.StdEncoding.EncodeToString([]byte(original)), "assignment_version": a.Version}
	}
	var f assignments.File
	if err := json.Unmarshal(call("peer", "POST", uploadPath, payload("答案.txt"), "", 200), &f); err != nil || f.ID == "" || f.Text != original || len(f.Data) != 0 {
		t.Fatal("upload receipt")
	}
	var duplicate assignments.File
	_ = json.Unmarshal(call("peer", "POST", uploadPath, payload("答案.txt"), "", 200), &duplicate)
	if f.ID != duplicate.ID {
		t.Fatal("upload retry duplicated original")
	}
	filePath := "/api/v1/assignment-files/" + f.ID
	call("", "GET", filePath, nil, "", 401)
	call("file-peer", "GET", filePath, nil, "", 404)
	call("outsider", "GET", filePath, nil, "", 404)
	call("class-teacher", "GET", filePath, nil, "", 404)
	call("class-teacher", "POST", uploadPath, payload("teacher.txt"), "", 403)
	call("outsider", "GET", uploadPath, nil, "", 403)
	call("peer", "POST", uploadPath, payload("../bad.txt"), "", 400)
	call("peer", "POST", uploadPath, payload("bad.png"), "", 400)
	large := payload("large.txt")
	large["data"] = base64.StdEncoding.EncodeToString(make([]byte, (4<<20)+1))
	call("peer", "POST", uploadPath, large, "", 400)
	input := map[string]any{"answer": "", "assignment_version": a.Version, "file_ids": []string{f.ID}}
	route := "/api/v1/assignments/" + a.ID + "/file-submissions"
	key := "answer-files-submit-key"
	call("file-peer", "POST", route, input, key, 404)
	call("peer", "POST", "/api/v1/assignments/"+other.ID+"/file-submissions", input, key, 404)
	repo.AssignmentHook = func(stage string, step int) error {
		if stage == "submit" && step == 3 {
			return errors.New("injected rollback")
		}
		return nil
	}
	call("peer", "POST", route, input, key, 503)
	repo.AssignmentHook = nil
	var draft []assignments.File
	_ = json.Unmarshal(call("peer", "GET", uploadPath, nil, "", 200), &draft)
	if len(draft) != 1 {
		t.Fatal("rollback lost file")
	}
	var accepted assignments.Accepted
	_ = json.Unmarshal(call("peer", "POST", route, input, key, 202), &accepted)
	var replay assignments.Accepted
	_ = json.Unmarshal(call("peer", "POST", route, input, key, 202), &replay)
	if replay != accepted {
		t.Fatal("submission retry mismatch")
	}
	stored, e := repo.GetSubmission(ctx, auth["peer"], accepted.SubmissionID)
	if e != nil || stored.Answer != "【答案.txt】\n"+original {
		t.Fatal("file-only text was not derived from the owned original")
	}
	changed := map[string]any{"answer": original, "assignment_version": a.Version}
	call("peer", "POST", route, changed, key, 409)
	for _, who := range []string{"peer", "class-teacher"} {
		var got assignments.File
		_ = json.Unmarshal(call(who, "GET", filePath, nil, "", 200), &got)
		if string(got.Data) != original || got.SHA256 != f.SHA256 {
			t.Fatal("original changed")
		}
	}
	call("peer", "POST", filePath+"/remove", map[string]any{}, "", 404)
	list := "/api/v1/submissions/" + accepted.SubmissionID + "/files"
	call("peer", "GET", list, nil, "", 200)
	call("class-teacher", "GET", list, nil, "", 200)
	call("file-peer", "GET", list, nil, "", 404)
	call("outsider", "GET", list, nil, "", 404)
	for i := 0; i < 6; i++ {
		call("peer", "POST", uploadPath, payload(fmt.Sprintf("draft%d.txt", i)), "", 200)
	}
	call("peer", "POST", uploadPath, payload("seventh.txt"), "", 409)
	_ = json.Unmarshal(call("peer", "GET", uploadPath, nil, "", 200), &draft)
	call("peer", "POST", "/api/v1/assignment-files/"+draft[0].ID+"/remove", map[string]any{}, "", 200)
	call("peer", "POST", uploadPath, payload("replacement.txt"), "", 200)
	if _, e := base.DB.ExecContext(ctx, "UPDATE assignments SET deadline=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", a.ID); e != nil {
		t.Fatal(e)
	}
	call("peer", "POST", uploadPath, payload("late.txt"), "", 409)
	// Real valid image, with no OCR service configured, must keep its original.
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 10, 10))); err != nil {
		t.Fatal(err)
	}
	imagePayload := map[string]any{"name": "手写答案.png", "data": base64.StdEncoding.EncodeToString(picture.Bytes()), "assignment_version": other.Version}
	var imageFile assignments.File
	_ = json.Unmarshal(call("peer", "POST", "/api/v1/assignments/"+other.ID+"/files", imagePayload, "", 200), &imageFile)
	if imageFile.ID == "" || imageFile.Text != "" {
		t.Fatal("valid image fallback receipt")
	}
	imageInput := map[string]any{"answer": "", "assignment_version": other.Version, "file_ids": []string{imageFile.ID}}
	imageRoute := "/api/v1/assignments/" + other.ID + "/file-submissions"
	call("peer", "POST", imageRoute, map[string]any{"answer": "", "assignment_version": other.Version}, "empty-answer-key-01", 400)
	call("file-peer", "POST", imageRoute, imageInput, "image-owner-key-01", 404)
	var imageAccepted, imageReplay assignments.Accepted
	_ = json.Unmarshal(call("peer", "POST", imageRoute, imageInput, "image-answer-key-01", 202), &imageAccepted)
	_ = json.Unmarshal(call("peer", "POST", imageRoute, imageInput, "image-answer-key-01", 202), &imageReplay)
	if imageAccepted != imageReplay {
		t.Fatal("file-only image replay changed receipt")
	}
	stored, e = repo.GetSubmission(ctx, auth["peer"], imageAccepted.SubmissionID)
	if e != nil || stored.Answer != assignments.AttachmentReviewAnswer {
		t.Fatal("image-only manual review marker missing")
	}
	var restored assignments.File
	_ = json.Unmarshal(call("class-teacher", "GET", "/api/v1/assignment-files/"+imageFile.ID, nil, "", 200), &restored)
	if !bytes.Equal(restored.Data, picture.Bytes()) {
		t.Fatal("teacher image original changed")
	}
	call("file-peer", "GET", "/api/v1/assignment-files/"+imageFile.ID, nil, "", 404)
	t.Log("image OCR unavailable: original retained, file-only accepted and replayed, teacher bytes exact, other students refused")
	t.Run("GW-01 PDF page preview respects file scope and revocation", func(t *testing.T) {
		pdf, err := repo.SaveAssignmentFile(ctx, auth["peer"], other.ID, other.Version, assignments.File{Name: "preview.pdf", MediaType: "application/pdf", Data: []byte("%PDF-renderer-fixture")})
		if err != nil {
			t.Fatal(err)
		}
		path := "/api/v1/assignment-files/" + pdf.ID + "/preview"
		calls := 0
		digest := sha256.Sum256(picture.Bytes())
		workspace.VisualRender = func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
			calls++
			return []assistant.VisionPage{{FileID: pdf.ID, Page: 1, SHA256: hex.EncodeToString(digest[:]), PNG: base64.StdEncoding.EncodeToString(picture.Bytes())}}, nil
		}
		for actor, status := range map[string]int{"": 401, "file-peer": 404, "outsider": 404, "class-teacher": 404} {
			call(actor, "GET", path+"?page=1", nil, "", status)
		}
		if calls != 0 {
			t.Fatal("unauthorized preview rendered")
		}
		for _, q := range []string{"", "?page=0", "?page=13", "?page=01", "?page=1&page=1", "?page=1&user=1"} {
			call("peer", "GET", path+q, nil, "", 400)
		}
		call("peer", "GET", path+"?page=1", nil, "", 200)
		call("peer", "GET", path+"?page=2", nil, "", 400)
		call("peer", "POST", imageRoute, map[string]any{"answer": "", "assignment_version": other.Version, "file_ids": []string{pdf.ID}}, "preview-pdf-submit-01", 202)
		call("class-teacher", "GET", path+"?page=1", nil, "", 200)
		workspace.VisualRender = func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
			return nil, identity.ErrUnavailable
		}
		call("peer", "GET", path+"?page=1", nil, "", 503)
		workspace.VisualRender = func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
			if _, err := base.DB.ExecContext(ctx, "UPDATE users SET enabled=0 WHERE id=?", auth["peer"].UserID); err != nil {
				t.Fatal(err)
			}
			return []assistant.VisionPage{{FileID: pdf.ID, Page: 1, SHA256: hex.EncodeToString(digest[:]), PNG: base64.StdEncoding.EncodeToString(picture.Bytes())}}, nil
		}
		call("peer", "GET", path+"?page=1", nil, "", 401)
		if _, err := base.DB.ExecContext(ctx, "UPDATE users SET enabled=1 WHERE id=?", auth["peer"].UserID); err != nil {
			t.Fatal(err)
		}
	})
}
