//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documentqueue"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
)

func epochDB(t *testing.T, suffix string, version int) *sql.DB {
	t.Helper()
	name := "ocr_migration_epoch_" + suffix
	db := connection(t, name, true)
	t.Cleanup(func() { execSQL(t, db, "DROP DATABASE `"+name+"`") })
	if err := (migrations.Executor{DB: db, Database: name}).Up(context.Background(), version); err != nil {
		t.Fatal(err)
	}
	seed6(t, db)
	return db
}
func sourceEpoch(t *testing.T, db *sql.DB, class int) uint64 {
	t.Helper()
	var epoch uint64
	err := db.QueryRow("SELECT source_epoch FROM semantic_source_epochs WHERE class_id=?", class).Scan(&epoch)
	if errors.Is(err, sql.ErrNoRows) {
		return 0
	}
	if err != nil {
		t.Fatal(err)
	}
	return epoch
}
func parsedWork(t *testing.T, s *documentqueue.Store, key string) documentqueue.Work {
	t.Helper()
	raw, err := os.ReadFile("/fixtures/development-positive.pdf")
	if err != nil {
		t.Fatal(err)
	}
	a, err := s.Enqueue(context.Background(), documentqueue.Upload{UserID: 1, ClassID: 1, Key: key, Title: "合成解析发布", Format: "pdf", Original: raw})
	if err != nil {
		t.Fatal(err)
	}
	owner, err := documentqueue.NewOwner()
	if err != nil {
		t.Fatal(err)
	}
	w, err := s.Claim(context.Background(), a.ID, owner)
	if err != nil {
		t.Fatal(err)
	}
	return w
}
func parsedResult() documentqueue.Result {
	pages := 1
	return documentqueue.Result{Status: "ready", Body: "课😀文", Pages: &pages, Locations: []documentqueue.Location{{Kind: "pdf_page", Unit: 1, Start: 0, End: 3}}}
}

func TestSemanticEpochParsedPublicationAtomic(t *testing.T) {
	db := epochDB(t, "parsed", 9)
	ctx := context.Background()
	s := &documentqueue.Store{DB: db, SemanticIndex: true}
	w := parsedWork(t, s, "epoch-parsed-key001")
	s.Hook = func(stage string) error {
		if stage == "finish-job" {
			return errors.New("controlled rollback after source epoch")
		}
		return nil
	}
	if s.Finish(ctx, w, parsedResult()) == nil {
		t.Fatal("rollback fixture did not fail")
	}
	if sourceEpoch(t, db, 1) != 0 {
		t.Fatal("epoch committed without source")
	}
	var status string
	if db.QueryRow("SELECT status FROM documents WHERE id=?", w.ID).Scan(&status) != nil || status != "processing" {
		t.Fatal("partial ready publication")
	}
	s.Hook = nil
	if err := s.Finish(ctx, w, parsedResult()); err != nil {
		t.Fatal(err)
	}
	if sourceEpoch(t, db, 1) != 1 {
		t.Fatal("ready source did not invalidate generation")
	}
	if s.Finish(ctx, w, parsedResult()) == nil || sourceEpoch(t, db, 1) != 1 {
		t.Fatal("old lease advanced epoch")
	}
}

func TestSemanticEpochOCRPublicationReplayAndRollback(t *testing.T) {
	db := epochDB(t, "ocr", 9)
	ctx := context.Background()
	s := &ocrreview.Store{DB: db, SemanticIndex: true}
	p := identity.Principal{UserID: "1", ClassID: "1", Role: "teacher", SessionID: "trusted-epoch-fixture"}
	if err := s.EnqueueOCR(ctx, p, "91"); err != nil {
		t.Fatal(err)
	}
	w, err := s.ClaimOCR(ctx, "91", "1")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile("/fixtures/actual-source.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = s.CommitOCR(ctx, w.Lease, raw); err != nil {
		t.Fatal(err)
	}
	if sourceEpoch(t, db, 1) != 0 {
		t.Fatal("unreviewed raw OCR became semantic source")
	}
	_, pages, err := ocrreview.DecodeSource(raw)
	if err != nil {
		t.Fatal(err)
	}
	input := ocrreview.Review{BaseRevision: 1, Acknowledged: true, Pages: pages}
	first, err := s.Save(ctx, p, "91", "epoch-review-key001", input)
	if err != nil {
		t.Fatal(err)
	}
	if sourceEpoch(t, db, 1) != 1 {
		t.Fatal("published review epoch")
	}
	replay, err := s.Save(ctx, p, "91", "epoch-review-key001", input)
	if err != nil || string(first) != string(replay) || sourceEpoch(t, db, 1) != 1 {
		t.Fatal("replay advanced source epoch")
	}
	input.BaseRevision = 2
	s.Hook = func(stage string) error {
		if stage == "before-commit" {
			return errors.New("controlled published head/epoch rollback")
		}
		return nil
	}
	if _, err = s.Save(ctx, p, "91", "epoch-review-key002", input); err == nil {
		t.Fatal("rollback did not fail")
	}
	if sourceEpoch(t, db, 1) != 1 {
		t.Fatal("epoch escaped review rollback")
	}
	var head int
	if db.QueryRow("SELECT published_revision FROM document_ocr_heads WHERE document_id=91").Scan(&head) != nil || head != 2 {
		t.Fatal("partial published head")
	}
	s.Hook = nil
	if _, err = s.Save(ctx, p, "91", "epoch-review-key002", input); err != nil {
		t.Fatal(err)
	}
	if sourceEpoch(t, db, 1) != 2 {
		t.Fatal("new revision did not advance epoch")
	}
	p.Role = "student"
	if _, err = s.Save(ctx, p, "91", "epoch-review-key003", input); err == nil || sourceEpoch(t, db, 1) != 2 {
		t.Fatal("student write changed freshness")
	}
}

func TestSemanticEpochConcurrentParsedSourcesNoLostUpdates(t *testing.T) {
	db := epochDB(t, "concurrent", 9)
	execSQL(t, db, "INSERT INTO classes(id,stable_key,name) VALUES(2,'epoch_other_class','另一班')")
	execSQL(t, db, "INSERT INTO semantic_source_epochs VALUES(2,77)")
	ctx := context.Background()
	s := &documentqueue.Store{DB: db, SemanticIndex: true}
	const n = 12
	works := make([]documentqueue.Work, n)
	for i := range works {
		works[i] = parsedWork(t, s, fmt.Sprintf("epoch-concurrent-%03d", i))
	}
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for _, w := range works {
		wg.Add(1)
		go func(work documentqueue.Work) { defer wg.Done(); errs <- s.Finish(ctx, work, parsedResult()) }(w)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if sourceEpoch(t, db, 1) != n {
		t.Fatal("concurrent ready publications lost an epoch")
	}
	if sourceEpoch(t, db, 2) != 77 {
		t.Fatal("publication altered another class epoch")
	}
}

func TestSemanticEpochOptInAndMissingSchemaFailClosed(t *testing.T) {
	db := epochDB(t, "old8", 8)
	ctx := context.Background()
	legacy := &documentqueue.Store{DB: db}
	w := parsedWork(t, legacy, "epoch-legacy-key001")
	if err := legacy.Finish(ctx, w, parsedResult()); err != nil {
		t.Fatal("default8 must not touch semantic tables", err)
	}
	candidate := &documentqueue.Store{DB: db, SemanticIndex: true}
	w = parsedWork(t, candidate, "epoch-missing-key01")
	if candidate.Finish(ctx, w, parsedResult()) == nil {
		t.Fatal("missing epoch storage silently allowed source publication")
	}
	var status string
	if db.QueryRow("SELECT status FROM documents WHERE id=?", w.ID).Scan(&status) != nil || status != "processing" {
		t.Fatal("source leaked on missing dependency")
	}
}
