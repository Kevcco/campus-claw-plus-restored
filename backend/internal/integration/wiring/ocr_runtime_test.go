//go:build integration && ocrruntime

package wiring

import (
	"bytes"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
)

// DI-SC-16..19: only the default production HTTPS path creates these records.
// No SQL writes, injected recognizer, alternate handler, or model service.
func TestOCRRuntimeProduction(t *testing.T) {
	ca, err := os.ReadFile("/fixtures/ca.pem")
	if err != nil {
		t.Fatal("CA unavailable")
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(ca) {
		t.Fatal("CA invalid")
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}}
	defer transport.CloseIdleConnections()
	type actor struct {
		token  string
		client *http.Client
	}
	newClient := func() *http.Client {
		jar, _ := cookiejar.New(nil)
		return &http.Client{Timeout: 7 * time.Second, Transport: transport, Jar: jar}
	}
	call := func(a actor, method, path, media, key string, body []byte, want int) []byte {
		t.Helper()
		req, _ := http.NewRequest(method, "https://campus.test"+path, bytes.NewReader(body))
		req.Header.Set("Origin", "https://campus.test")
		if a.token != "" {
			req.Header.Set("Authorization", "Bearer "+a.token)
		}
		if media != "" {
			req.Header.Set("Content-Type", media)
		}
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		res, e := a.client.Do(req)
		if e != nil {
			t.Fatal("trusted OCR HTTPS unavailable")
		}
		defer res.Body.Close()
		raw, e := io.ReadAll(io.LimitReader(res.Body, 28<<20))
		if e != nil || res.StatusCode != want {
			t.Fatalf("OCR HTTPS %s %s got%d want%d", method, path, res.StatusCode, want)
		}
		if len(res.Header.Get("X-Request-ID")) != 32 || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatal("private response headers")
		}
		if strings.HasSuffix(path, "/download") && want == 200 {
			if res.Header.Get("X-Content-Type-Options") != "nosniff" || res.Header.Get("Content-Type") != "image/png" || !strings.HasPrefix(res.Header.Get("Content-Disposition"), `attachment; filename="document-`) {
				t.Fatal("original attachment contract")
			}
		}
		if want == 201 && !strings.HasSuffix(res.Header.Get("Location"), "/ocr-revisions/2") {
			t.Fatal("review Location")
		}
		return raw
	}
	var seed struct {
		Users []struct{ Username, Password string }
	}
	raw, e := os.ReadFile("/fixtures/document-seed.json")
	if e != nil || json.Unmarshal(raw, &seed) != nil {
		t.Fatal("owned seed unavailable")
	}
	login := func(name string) actor {
		t.Helper()
		a := actor{client: newClient()}
		for _, u := range seed.Users {
			if u.Username == name {
				body, _ := json.Marshal(map[string]string{"username": u.Username, "password": u.Password})
				var session struct {
					Token string `json:"access_token"`
				}
				if json.Unmarshal(call(a, "POST", "/api/v1/auth/login", "application/json", "", body, 200), &session) != nil || session.Token == "" {
					t.Fatal("OCR actor login")
				}
				a.token = session.Token
				return a
			}
		}
		t.Fatal("OCR actor missing")
		return a
	}
	type proof struct {
		ID        string
		Accepted  json.RawMessage
		SourceSHA string
		Review    ocrreview.Review
		Receipt   json.RawMessage
		Phases    []string
	}
	statePath := "/fixtures/ocr-runtime-proof.json"
	var state proof
	raw, e = os.ReadFile(statePath)
	if e != nil || json.Unmarshal(raw, &state) != nil {
		t.Fatal("owned proof unavailable")
	}
	phase := os.Getenv("OCR_RUNTIME_STAGE")
	for _, previous := range state.Phases {
		if previous == phase {
			t.Fatal("duplicate OCR phase")
		}
	}
	original, e := os.ReadFile("/ocr-input/dev-01.png")
	if e != nil {
		t.Fatal("public development image unavailable")
	}
	var multipartBody bytes.Buffer
	writer := multipart.NewWriter(&multipartBody)
	writer.WriteField("title", "默认识别课堂😀")
	part, _ := writer.CreateFormFile("file", "lecture.png")
	part.Write(original)
	writer.Close()
	teacher := login("ocr-teacher")
	if phase == "main" {
		if state.ID != "" {
			t.Fatal("OCR proof already initialized")
		}
		state.Accepted = call(teacher, "POST", "/api/v1/documents", writer.FormDataContentType(), "default-ocr-upload01", multipartBody.Bytes(), 202)
		var d documents.Document
		if json.Unmarshal(state.Accepted, &d) != nil || !documents.ValidDocumentWithImages(d, true) || d.Format != "png" || d.Status != "needs_ocr" || d.Attempts != 0 {
			t.Fatal("image v1 acceptance")
		}
		state.ID = d.ID
	}
	if state.ID == "" {
		t.Fatal("main OCR phase required")
	}
	path := "/api/v1/documents/" + state.ID
	student := login("ocr-student-a")
	if phase == "main" {
		call(student, "GET", path, "", "", nil, 404)
		call(student, "GET", path+"/ocr", "", "", nil, 404)
		var status ocrreview.Status
		if json.Unmarshal(call(teacher, "GET", path+"/ocr", "", "", nil, 200), &status) != nil || !status.CanStart {
			t.Fatal("explicit start required")
		}
		call(teacher, "POST", path+"/ocr-jobs", "", "", nil, 202)
		deadline := time.Now().Add(45 * time.Second)
		for {
			if json.Unmarshal(call(teacher, "GET", path+"/ocr", "", "", nil, 200), &status) != nil {
				t.Fatal("OCR status decode")
			}
			if status.Status == "needs_review" {
				break
			}
			if status.Status == "failed" || time.Now().After(deadline) {
				t.Fatal("actual native OCR failed or exceeded budget")
			}
			time.Sleep(200 * time.Millisecond)
		}
		if status.Attempts != 1 || status.PublishedRevision != nil {
			t.Fatal("recognition must not auto-publish")
		}
		source := call(teacher, "GET", path+"/ocr-source", "", "", nil, 200)
		sum := sha256.Sum256(source)
		state.SourceSHA = hex.EncodeToString(sum[:])
		var revision ocrreview.Revision
		if json.Unmarshal(call(teacher, "GET", path+"/ocr-revisions/1", "", "", nil, 200), &revision) != nil || revision.Kind != "ocr" || len(revision.Pages) != 1 || len(revision.Body) < 10 {
			t.Fatal("native OCR source revision")
		}
		state.Review = ocrreview.Review{BaseRevision: 1, Acknowledged: true, Pages: revision.Pages}
		state.Review.Pages[0].Text += "\n默认OCR出处😀"
		payload, _ := json.Marshal(state.Review)
		state.Receipt = call(teacher, "POST", path+"/ocr-reviews", "application/json", "default-ocr-review01", payload, 201)
		for _, name := range []string{"ocr-student-b", "ocr-teacher-b"} {
			other := login(name)
			for _, suffix := range []string{"", "/download", "/ocr", "/ocr-revisions/2"} {
				call(other, "GET", path+suffix, "", "", nil, 404)
			}
			var found struct {
				Items []struct {
					ocrreview.Citation
					URL string `json:"url"`
				}
			}
			if json.Unmarshal(call(other, "GET", "/api/v1/ocr-search?mode=keyword&q="+url.QueryEscape("默认OCR出处😀"), "", "", nil, 200), &found) != nil || len(found.Items) != 0 {
				t.Fatal("cross-class OCR search")
			}
		}
	}
	if !bytes.Equal(call(teacher, "POST", "/api/v1/documents", writer.FormDataContentType(), "default-ocr-upload01", multipartBody.Bytes(), 202), state.Accepted) {
		t.Fatal("image original202 replay")
	}
	payload, _ := json.Marshal(state.Review)
	if !bytes.Equal(call(teacher, "POST", path+"/ocr-reviews", "application/json", "default-ocr-review01", payload, 201), state.Receipt) {
		t.Fatal("lost review receipt must replay revision2 exactly")
	}
	var status ocrreview.Status
	if json.Unmarshal(call(student, "GET", path+"/ocr", "", "", nil, 200), &status) != nil || status.Status != "ready" || status.LatestRevision == nil || *status.LatestRevision != 2 || status.PublishedRevision == nil || *status.PublishedRevision != 2 {
		t.Fatal("published revision persistence")
	}
	sum := sha256.Sum256(call(teacher, "GET", path+"/ocr-source", "", "", nil, 200))
	if hex.EncodeToString(sum[:]) != state.SourceSHA {
		t.Fatal("raw OCR snapshot rewritten")
	}
	if !bytes.Equal(call(student, "GET", path+"/download", "", "", nil, 200), original) {
		t.Fatal("image original bytes changed")
	}
	var detail documents.Detail
	if json.Unmarshal(call(student, "GET", path, "", "", nil, 200), &detail) != nil || detail.Body != nil || detail.Document.Status != "needs_ocr" {
		t.Fatal("raw body must stay separate from published review")
	}
	var revision ocrreview.Revision
	if json.Unmarshal(call(student, "GET", path+"/ocr-revisions/2", "", "", nil, 200), &revision) != nil || revision.Kind != "review" || revision.Body != state.Review.Pages[0].Text {
		t.Fatal("review text persistence")
	}
	var found struct {
		Items []struct {
			ocrreview.Citation
			URL string `json:"url"`
		}
	}
	if json.Unmarshal(call(student, "GET", "/api/v1/ocr-search?mode=keyword&q="+url.QueryEscape("默认OCR出处😀")+"&top_k=10", "", "", nil, 200), &found) != nil || len(found.Items) != 1 {
		t.Fatal("published OCR search")
	}
	c := found.Items[0]
	chars := []rune(revision.Body)
	if c.URL != path+"/ocr-revisions/2" || c.DocumentID != state.ID || c.Revision != 2 || c.Page != 1 || c.Start < 0 || c.End > len(chars) || string(chars[c.Start:c.End]) != c.Quote {
		t.Fatal("same-version Unicode citation")
	}
	call(student, "GET", path+"/ocr-source", "", "", nil, 403)
	call(student, "GET", path+"/ocr-revisions/1", "", "", nil, 404)
	call(student, "POST", path+"/ocr-reviews", "application/json", "student-review-denied", payload, 403)
	state.Phases = append(state.Phases, phase)
	raw, _ = json.Marshal(state)
	if os.WriteFile(statePath, raw, 0600) != nil {
		t.Fatal("proof write failed")
	}
	t.Log("DI-SC-16..19 default HTTPS native OCR, reviewed revision2, original replay, immutable source and class-bound Unicode citation passed: " + phase)
}
