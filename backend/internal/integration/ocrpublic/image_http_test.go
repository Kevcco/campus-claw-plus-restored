//go:build imagepublic

package ocrpublic

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
)

func imageMultipart(t *testing.T, name string, raw []byte) ([]byte, string) {
	t.Helper()
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	if e := w.WriteField("title", "图片课堂原件"); e != nil {
		t.Fatal(e)
	}
	part, e := w.CreateFormFile("file", name)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = part.Write(raw); e != nil {
		t.Fatal(e)
	}
	if e = w.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes(), w.FormDataContentType()
}

type imageReply struct {
	code   int
	body   []byte
	header http.Header
	err    error
}

func (f *fixture) imageRequest(method, path, actor, key, media string, body []byte) imageReply {
	req, e := http.NewRequest(method, f.server.URL+path, bytes.NewReader(body))
	if e != nil {
		return imageReply{err: e}
	}
	if actor != "" {
		req.Header.Set("Authorization", "Bearer "+f.actors[actor].Body.AccessToken)
	}
	if method == "POST" {
		req.Header.Set("Origin", "https://campus.test")
	}
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	if media != "" {
		req.Header.Set("Content-Type", media)
	}
	resp, e := f.server.Client().Do(req)
	if e != nil {
		return imageReply{err: e}
	}
	defer resp.Body.Close()
	raw, e := io.ReadAll(resp.Body)
	return imageReply{resp.StatusCode, raw, resp.Header.Clone(), e}
}
func (f *fixture) imageCheck(r imageReply, want int, path, method string) []byte {
	f.t.Helper()
	if r.err != nil || r.code != want {
		f.t.Fatalf("image HTTPS %s: got%d want%d err%v", path, r.code, want, r.err)
	}
	if r.header.Get("Cache-Control") != "no-store" || len(r.header.Get("X-Request-ID")) != 32 {
		f.t.Fatal("private headers")
	}
	if json.Valid(r.body) {
		f.rows = append(f.rows, response{path, method, want, json.RawMessage(r.body), r.header.Get("Location")})
	}
	return r.body
}
func (f *fixture) imageCall(method, path, actor, key, media string, body []byte, want int) []byte {
	pattern := path
	if f.id != "" {
		pattern = strings.Replace(path, "/documents/"+f.id, "/documents/{id}", 1)
	}
	return f.imageCheck(f.imageRequest(method, path, actor, key, media, body), want, pattern, method)
}
func (f *fixture) imageMetadata(actor string, want int) documents.Detail {
	raw := f.imageCall("GET", "/api/v1/documents/"+f.id, actor, "", "", nil, want)
	var out documents.Detail
	if want == 200 {
		if json.Unmarshal(raw, &out) != nil || !documents.ValidDetailWithImages(out, true) {
			f.t.Fatal("image detail")
		}
	}
	return out
}
func (f *fixture) imageList(actor string, total int) documents.Page {
	raw := f.imageCall("GET", "/api/v1/documents", actor, "", "", nil, 200)
	var out documents.Page
	if json.Unmarshal(raw, &out) != nil || out.Total != int64(total) || len(out.Items) != total {
		f.t.Fatalf("image list count %d want%d", out.Total, total)
	}
	return out
}
func (f *fixture) uploadImage(name, key string) ([]byte, []byte, string) {
	raw, e := os.ReadFile("/fixtures/" + name)
	if e != nil {
		f.t.Fatal(e)
	}
	body, media := imageMultipart(f.t, name, raw)
	accepted := f.imageCall("POST", "/api/v1/documents", "teacher-a", key, media, body, 202)
	var d documents.Document
	if json.Unmarshal(accepted, &d) != nil || !documents.ValidSnapshotWithImages(accepted, d.ID, documents.Upload{Title: "图片课堂原件", Format: d.Format, Raw: raw}, true) {
		f.t.Fatal("image202")
	}
	f.id = d.ID
	return raw, body, media
}
func (f *fixture) publishImage() {
	f.call("POST", f.path("ocr-jobs"), "teacher-a", "", nil, 202)
	p := f.actors["teacher-a"].Body.Principal
	work, e := f.store.ClaimOCR(context.Background(), f.id, p.ClassID)
	if e != nil {
		f.t.Fatal(e)
	}
	raw, e := os.ReadFile("/fixtures/image-source.json")
	if e != nil {
		f.t.Fatal(e)
	}
	if e = f.store.CommitOCR(context.Background(), work.Lease, raw); e != nil {
		f.t.Fatal(e)
	}
	in := ocrreview.Review{BaseRevision: 1, Acknowledged: true, Pages: []ocrreview.Page{{Page: 1, Text: "教师发布校对😀"}}}
	f.call("POST", f.path("ocr-reviews"), "teacher-a", "image-review-key01", encode(in), 201)
}

func TestImagePublicHTTPSAtomicReplayWithoutAutomaticJobs(t *testing.T) {
	f := setup(t, 80)
	raw, e := os.ReadFile("/fixtures/original.png")
	if e != nil {
		t.Fatal(e)
	}
	body, media := imageMultipart(t, "CLASS.PNG", raw)
	var wg sync.WaitGroup
	replies := make(chan imageReply, 20)
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			replies <- f.imageRequest("POST", "/api/v1/documents", "teacher-a", "concurrent-image01", media, body)
		}()
	}
	wg.Wait()
	close(replies)
	successes, limited := 0, 0
	var original []byte
	for r := range replies {
		if r.code == 429 {
			f.imageCheck(r, 429, "/api/v1/documents", "POST")
			limited++
			continue
		}
		snapshot := f.imageCheck(r, 202, "/api/v1/documents", "POST")
		successes++
		if original == nil {
			original = append([]byte(nil), snapshot...)
		} else if !bytes.Equal(original, snapshot) {
			t.Fatal("not original202")
		}
	}
	if successes != 12 || limited != 8 {
		t.Fatalf("shared quota got %d/%d", successes, limited)
	}
	var d documents.Document
	if json.Unmarshal(original, &d) != nil {
		t.Fatal("accepted")
	}
	f.id = d.ID
	for _, table := range []string{"document_parse_jobs", "document_ocr_jobs"} {
		var count int
		if e = f.db.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE document_id=?", f.id).Scan(&count); e != nil || count != 0 {
			t.Fatal("automatic job", table, e)
		}
	}
	var count int
	if e = f.db.QueryRow("SELECT COUNT(*) FROM document_idempotency WHERE document_id=?", f.id).Scan(&count); e != nil || count != 1 {
		t.Fatal("idempotency cardinality", e)
	}
	f.minute.Add(1)
	if replay := f.imageCall("POST", "/api/v1/documents", "teacher-a", "concurrent-image01", media, body, 202); !bytes.Equal(replay, original) {
		t.Fatal("refresh replay changed")
	}
	other, otherMedia := imageMultipart(t, "CLASS.PNG", append(append([]byte(nil), raw...), 0))
	f.imageCall("POST", "/api/v1/documents", "teacher-a", "concurrent-image01", otherMedia, other, 400)
	other, otherMedia = imageMultipart(t, "CLASS.PNG", raw)
	other = bytes.Replace(other, []byte("图片课堂原件"), []byte("另一个标题"), 1)
	f.imageCall("POST", "/api/v1/documents", "teacher-a", "concurrent-image01", otherMedia, other, 409)
	f.imageMetadata("teacher-a", 200)
	f.imageMetadata("student-a", 404)
	f.imageMetadata("teacher-b", 404)
	f.imageList("student-a", 0)
	f.imageCall("POST", "/api/v1/documents", "student-a", "student-image-key", media, body, 403)
	f.imageCall("POST", f.path("retry"), "teacher-a", "", "", nil, 409)
	f.repo.DocumentHook = func(stage string) error {
		if stage == "enqueue-snapshot" {
			return errors.New("controlled transaction rollback")
		}
		return nil
	}
	f.imageCall("POST", "/api/v1/documents", "teacher-a", "rolled-back-key01", media, body, 503)
	f.repo.DocumentHook = nil
	if e = f.db.QueryRow("SELECT COUNT(*) FROM document_idempotency WHERE idempotency_key=?", []byte("rolled-back-key01")).Scan(&count); e != nil || count != 0 {
		t.Fatal("partial rollback", e)
	}
}

func TestImagePublicPublishedVisibilityDownloadsAndSnapshot(t *testing.T) {
	f := setup(t, 81)
	raw, _, _ := f.uploadImage("original.png", "image-upload-key01")
	f.imageMetadata("student-a", 404)
	f.publishImage()
	f.imageMetadata("student-a", 200)
	f.imageList("student-a", 1)
	r := f.imageRequest("GET", f.path("download"), "student-a", "", "", nil)
	f.imageCheck(r, 200, "/api/v1/documents/{id}/download", "GET")
	if !bytes.Equal(r.body, raw) || r.header.Get("Content-Type") != "image/png" || r.header.Get("X-Content-Type-Options") != "nosniff" || r.header.Get("Content-Disposition") != `attachment; filename="document-`+f.id+`.png"` {
		t.Fatal("PNG original download changed")
	}
	f.imageCall("GET", f.path("download"), "student-b", "", "", nil, 404)
	f.imageCall("GET", f.path("download"), "teacher-b", "", "", nil, 404)
	f.call("GET", f.path("ocr-source"), "student-a", "", nil, 403)
	f.repo.DocumentHook = func(stage string) error {
		if stage == "list-count" {
			_, e := f.db.Exec("UPDATE document_ocr_heads SET published_revision=NULL WHERE document_id=?", f.id)
			return e
		}
		return nil
	}
	f.imageList("student-a", 1)
	f.repo.DocumentHook = nil
	f.imageList("student-a", 0)
	f.imageMetadata("student-a", 404)
	if _, e := f.db.Exec("UPDATE document_ocr_heads SET published_revision=1 WHERE document_id=?", f.id); e != nil {
		t.Fatal(e)
	}
	f.imageList("student-a", 0)
	f.imageMetadata("student-a", 404)
	if _, e := f.db.Exec("UPDATE document_ocr_heads SET published_revision=2 WHERE document_id=?", f.id); e != nil {
		t.Fatal(e)
	}
	if _, e := f.db.Exec("UPDATE document_ocr_revisions SET body='controlled malformed published fixture' WHERE document_id=? AND revision=2", f.id); e != nil {
		t.Fatal(e)
	}
	f.imageList("student-a", 0)
	f.imageMetadata("student-a", 404)
	_, _, _ = f.uploadImage("original.jpg", "jpeg-upload-key01")
	r = f.imageRequest("GET", f.path("download"), "teacher-a", "", "", nil)
	f.imageCheck(r, 200, "/api/v1/documents/{id}/download", "GET")
	jpeg, e := os.ReadFile("/fixtures/original.jpg")
	if e != nil || !bytes.Equal(r.body, jpeg) || r.header.Get("Content-Type") != "image/jpeg" || r.header.Get("Content-Disposition") != `attachment; filename="document-`+f.id+`.jpg"` {
		t.Fatal("JPEG original download changed")
	}
	if _, e = f.db.Exec("UPDATE documents SET original_digest=UNHEX(SHA2('controlled bad original',256)) WHERE id=?", f.id); e != nil {
		t.Fatal(e)
	}
	f.imageCall("GET", f.path("download"), "teacher-a", "", "", nil, 503)
	p := f.actors["student-a"].Body.Principal
	if e = f.auth.Revoke(context.Background(), p.UserID, strings.Repeat("b", 32)); e != nil {
		t.Fatal(e)
	}
	f.imageCall("GET", "/api/v1/documents", "student-a", "", "", nil, 401)
}

// DI-SC-17/18: default8 gives published scanned PDFs the same trustworthy
// original visibility as PNG/JPEG without changing their original v1 snapshot.
func TestImagePublicScannedPDFPublishedOriginalVisibility(t *testing.T) {
	f := setup(t, 82)
	before := f.imageMetadata("teacher-a", 200)
	f.imageMetadata("student-a", 404)
	f.imageList("student-a", 0)
	f.imageCall("GET", f.path("download"), "student-a", "", "", nil, 404)
	f.source()
	f.imageMetadata("student-a", 404)
	f.call("POST", f.path("ocr-reviews"), "teacher-a", "pdf-review-key001", encode(review()), 201)
	after := f.imageMetadata("student-a", 200)
	if !bytes.Equal(encode(before), encode(after)) || after.Document.Format != "pdf" || after.Document.Status != "needs_ocr" || after.Body != nil {
		t.Fatal("published OCR must preserve scanned PDF original metadata without exposing raw text")
	}
	f.imageList("student-a", 1)
	r := f.imageRequest("GET", f.path("download"), "student-a", "", "", nil)
	f.imageCheck(r, 200, "/api/v1/documents/{id}/download", "GET")
	if !bytes.Equal(r.body, f.original) || r.header.Get("Content-Type") != "application/pdf" || r.header.Get("Content-Disposition") != `attachment; filename="document-`+f.id+`.pdf"` {
		t.Fatal("published PDF original bytes or attachment changed")
	}
	for _, actor := range []string{"student-b", "teacher-b"} {
		f.imageMetadata(actor, 404)
		f.imageCall("GET", f.path("download"), actor, "", "", nil, 404)
	}
	f.call("GET", f.path("ocr-source"), "student-a", "", nil, 403)
	f.repo.DocumentHook = func(stage string) error {
		if stage == "list-count" {
			_, e := f.db.Exec("UPDATE document_ocr_heads SET published_revision=NULL WHERE document_id=?", f.id)
			return e
		}
		return nil
	}
	f.imageList("student-a", 1)
	f.repo.DocumentHook = nil
	f.imageList("student-a", 0)
	f.imageMetadata("student-a", 404)
	f.imageCall("GET", f.path("download"), "student-a", "", "", nil, 404)
	for _, revision := range []int{1, 2} {
		if _, e := f.db.Exec("UPDATE document_ocr_heads SET published_revision=? WHERE document_id=?", revision, f.id); e != nil {
			t.Fatal(e)
		}
		if revision == 2 {
			if _, e := f.db.Exec("UPDATE document_ocr_revisions SET body='invalid published PDF fixture' WHERE document_id=? AND revision=2", f.id); e != nil {
				t.Fatal(e)
			}
		}
		f.imageList("student-a", 0)
		f.imageMetadata("student-a", 404)
		f.imageCall("GET", f.path("download"), "student-a", "", "", nil, 404)
	}
	if !bytes.Equal(encode(before), encode(f.imageMetadata("teacher-a", 200))) {
		t.Fatal("original metadata changed after publish/hide")
	}
}
