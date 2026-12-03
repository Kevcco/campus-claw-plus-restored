//go:build ocrpipeline

package ocrpipeline

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/privateocr"
)

func TestRealMixedPDFWorkerPreservesTextLayerAndOriginalSource(t *testing.T) {
	db, e := sql.Open("mysql", "root:"+os.Getenv("MYSQL_PWD")+"@tcp(mysql:3306)/ocr_probe?parseTime=true&charset=utf8mb4&timeout=2s&readTimeout=5s&writeTimeout=5s")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	for _, table := range []string{"document_ocr_jobs", "document_ocr_sources", "document_ocr_review_keys", "document_ocr_chunks", "document_ocr_heads", "document_ocr_revisions", "document_idempotency", "document_parse_jobs", "document_chunks", "document_locations", "documents"} {
		if _, e = db.ExecContext(ctx, "DELETE FROM "+table); e != nil {
			t.Fatal(e)
		}
	}
	original, e := os.ReadFile("/fixtures/mixed.pdf")
	if e != nil {
		t.Fatal(e)
	}
	digest := sha256.Sum256(original)
	if _, e = db.ExecContext(ctx, "INSERT INTO documents(id,class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,attempts,page_count,created_at,updated_at) VALUES(93,1,1,'真实混合PDF','pdf',1,'needs_ocr',?,?,?,1,3,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))", original, digest[:], len(original)); e != nil {
		t.Fatal(e)
	}
	store := &ocrreview.Store{DB: db}
	teacher := identity.Principal{UserID: "1", ClassID: "1", Role: "teacher", SessionID: "trusted-mixed-fixture"}
	if e = store.EnqueueOCR(ctx, teacher, "93"); e != nil {
		t.Fatal(e)
	}
	client, e := privateocr.New(privateocr.Origin, os.Getenv("DOCUMENT_PARSER_TOKEN"))
	if e != nil {
		t.Fatal(e)
	}
	defer client.Close()
	workerCtx, stop := context.WithCancel(ctx)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- store.RunOCR(workerCtx, client.Recognize) }()
	for {
		var state string
		if e = db.QueryRowContext(ctx, "SELECT state FROM document_ocr_jobs WHERE document_id=93").Scan(&state); e != nil {
			t.Fatal(e)
		}
		if state == "succeeded" {
			break
		}
		if state == "failed" {
			t.Fatal("mixed worker failed")
		}
		select {
		case <-ctx.Done():
			t.Fatal("mixed worker deadline")
		case <-time.After(50 * time.Millisecond):
		}
	}
	stop()
	if e = <-done; e != nil {
		t.Fatal(e)
	}
	raw, e := store.ReadSource(ctx, teacher, "93")
	if e != nil {
		t.Fatal(e)
	}
	source, pages, e := ocrreview.DecodeSource(raw)
	if e != nil || len(pages) != 3 {
		t.Fatal("mixed persisted source", e)
	}
	for i, want := range []string{"text_layer", "ocr", "text_layer"} {
		if source.Pages[i].Source != want || (len(source.Pages[i].Words) > 0) != (want == "ocr") {
			t.Fatal("invented page provenance", i)
		}
	}
	if pages[0].Text != "Text layer must survive exactly: Campus 2026." || pages[2].Text != "Final text page preserves punctuation: A+B=3." {
		t.Fatal("text layer changed")
	}
	if e = os.WriteFile("/evidence/mixed-source.json", raw, 0644); e != nil {
		t.Fatal(e)
	}
	pages[1].Text += "\n教师核对😀"
	if _, e = store.Save(ctx, teacher, "93", "mixed-review-key001", ocrreview.Review{BaseRevision: 1, Acknowledged: true, Pages: pages}); e != nil {
		t.Fatal(e)
	}
	student := teacher
	student.Role = "student"
	citations, e := store.Search(ctx, student, "Text layer", 20)
	if e != nil || len(citations) == 0 {
		t.Fatal("mixed reviewed search", e)
	}
	for _, c := range citations {
		if c.Revision != 2 || c.Page != 1 {
			t.Fatal("mixed citation")
		}
	}
	student.ClassID = "2"
	if cross, e := store.Search(ctx, student, "Text layer", 20); e != nil || len(cross) != 0 {
		t.Fatal("mixed cross-class leak", e)
	}
	after, e := store.ReadSource(ctx, teacher, "93")
	if e != nil || !bytes.Equal(raw, after) {
		t.Fatal("mixed source changed after review", e)
	}
	snapshot, _ := json.Marshal(map[string]any{"pages": 3, "sources": []string{"text_layer", "ocr", "text_layer"}, "review_revision": 2, "citations": len(citations), "cross_class_results": 0, "source_unchanged": true})
	if e = os.WriteFile("/evidence/mixed-summary.json", snapshot, 0644); e != nil {
		t.Fatal(e)
	}
	t.Log("MIXED " + string(snapshot))
}
