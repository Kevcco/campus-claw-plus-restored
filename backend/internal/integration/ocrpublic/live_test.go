//go:build ocrlive

package ocrpublic

import (
	"context"
	"encoding/json"
	"encoding/pem"
	"os"
	"regexp"
	"strconv"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documentqueue"
	"github.com/zwh9616/campus-claw-plus/backend/internal/privateocr"
)

// DI-SC-11/13/18/19. Test-owned assembly only: actual identity cookies, public
// handlers, Target8, persistent worker and native private OCR. The browser uses
// the exported public TLS certificate; no principal or recognition stub.
func TestOCRLiveBrowserFixture(t *testing.T) {
	raw, e := os.ReadFile("/evidence/origin.txt")
	if e != nil || !regexp.MustCompile(`^https://campus\.test:[1-9][0-9]{0,4}$`).Match(raw) {
		t.Fatal("bounded test origin required")
	}
	f := setupOrigin(t, 82, string(raw), true)
	if e = os.WriteFile("/evidence/api-cert.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: f.server.Certificate().Raw}), 0644); e != nil {
		t.Fatal(e)
	}
	images := []map[string]string{}
	for _, row := range []struct{ file, format string }{{"original.png", "png"}, {"original.jpg", "jpeg"}} {
		original, e := os.ReadFile("/fixtures/" + row.file)
		if e != nil {
			t.Fatal(e)
		}
		upload := f.upload
		upload.Key, upload.Title, upload.Format, upload.Original = "live-original-"+row.format, "图片原件 "+row.format, row.format, original
		accepted, e := (&documentqueue.Store{DB: f.db, ImageOriginals: true}).Enqueue(context.Background(), upload)
		if e != nil {
			t.Fatal(e)
		}
		images = append(images, map[string]string{"id": strconv.FormatUint(accepted.ID, 10), "file": row.file})
	}
	client, e := privateocr.New(privateocr.Origin, os.Getenv("DOCUMENT_PARSER_TOKEN"))
	if e != nil {
		t.Fatal(e)
	}
	defer client.Close()
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	done := make(chan error, 1)
	go func() { done <- f.store.RunOCR(ctx, client.Recognize) }()
	a, b := f.actors["teacher-a"].Body.Principal.ClassID, f.actors["teacher-b"].Body.Principal.ClassID
	ready, _ := json.Marshal(map[string]any{"document_id": f.id, "class_a": a, "class_b": b, "images": images})
	if e = os.WriteFile("/evidence/ready.json", ready, 0644); e != nil {
		t.Fatal(e)
	}
	deadline := time.After(240 * time.Second)
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case e := <-done:
			t.Fatal("worker stopped before browser completed", e)
		case <-deadline:
			t.Fatal("browser fixture deadline")
		case <-ticker.C:
			if _, e := os.Stat("/evidence/browser-stop"); e == nil {
				stop()
				if e = <-done; e != nil {
					t.Fatal(e)
				}
				var revisions, keys, sources, jobs int
				for query, destination := range map[string]*int{
					"SELECT COUNT(*) FROM document_ocr_revisions":                    &revisions,
					"SELECT COUNT(*) FROM document_ocr_review_keys":                  &keys,
					"SELECT COUNT(*) FROM document_ocr_sources":                      &sources,
					"SELECT COUNT(*) FROM document_ocr_jobs WHERE state='succeeded'": &jobs,
				} {
					if e = f.db.QueryRow(query).Scan(destination); e != nil {
						t.Fatal(e)
					}
				}
				proof, _ := json.Marshal(map[string]int{"revisions": revisions, "review_keys": keys, "sources": sources, "succeeded_jobs": jobs})
				if e = os.WriteFile("/evidence/sql-summary.json", proof, 0644); e != nil {
					t.Fatal(e)
				}
				return
			}
		}
	}
}
