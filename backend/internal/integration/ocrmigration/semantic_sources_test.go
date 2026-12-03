//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documentqueue"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func sourcePrincipals(t *testing.T, db *sql.DB) (identity.Principal, identity.Principal, identity.Principal) {
	t.Helper()
	execSQL(t, db, "INSERT INTO users(id,username,password_hash,role) VALUES(2,'source_student','unusable','student'),(3,'source_other_teacher','unusable','teacher')")
	execSQL(t, db, "INSERT INTO classes(id,stable_key,name) VALUES(2,'source_other_class','另一班')")
	execSQL(t, db, "INSERT INTO class_memberships(user_id,class_id) VALUES(1,1),(2,1),(3,2)")
	expires := time.Now().UTC().Add(time.Hour).Format("2006-01-02T15:04:05.000Z")
	principals := []identity.Principal{{UserID: "1", Role: "teacher", ClassID: "1", SessionID: strings.Repeat("1", 32), SessionVersion: 1, ExpiresAt: expires}, {UserID: "2", Role: "student", ClassID: "1", SessionID: strings.Repeat("2", 32), SessionVersion: 1, ExpiresAt: expires}, {UserID: "3", Role: "teacher", ClassID: "2", SessionID: strings.Repeat("3", 32), SessionVersion: 1, ExpiresAt: expires}}
	for _, p := range principals {
		execSQL(t, db, "INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,?,?,1,1,UNHEX(SHA2(?,256)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", p.SessionID, p.UserID, p.ClassID, p.SessionID)
	}
	return principals[0], principals[1], principals[2]
}

func sourceParsed(t *testing.T, db *sql.DB, key string) uint64 {
	t.Helper()
	q := &documentqueue.Store{DB: db, SemanticIndex: true}
	w := parsedWork(t, q, key)
	r := parsedResult()
	r.Body = strings.Repeat("课😀", 2001)
	r.Locations[0].End = 4002
	if err := q.Finish(context.Background(), w, r); err != nil {
		t.Fatal(err)
	}
	return w.ID
}

func sourceReviewed(t *testing.T, db *sql.DB, p identity.Principal) ocrreview.Review {
	t.Helper()
	ctx := context.Background()
	s := &ocrreview.Store{DB: db, SemanticIndex: true}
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
	_, pages, err := ocrreview.DecodeSource(raw)
	if err != nil {
		t.Fatal(err)
	}
	pages[0].Text = strings.Repeat("核😀", 2251)
	in := ocrreview.Review{BaseRevision: 1, Acknowledged: true, Pages: pages}
	if _, err = s.Save(ctx, p, "91", "source-review-key01", in); err != nil {
		t.Fatal(err)
	}
	in.BaseRevision = 2
	return in
}

func snapshot(t *testing.T, store *mysqlstore.Store, p identity.Principal) semantic.Snapshot {
	t.Helper()
	out, err := store.SemanticSnapshot(context.Background(), p)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestSemanticSourcesCompletePublishedAndClassScoped(t *testing.T) {
	db := epochDB(t, "sources_selection", 9)
	teacher, student, other := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	empty := snapshot(t, store, teacher)
	if len(empty.Sources) != 0 || empty.Epoch != 0 {
		t.Fatal("unprocessed document was indexed")
	}
	sourceParsed(t, db, "source-parsed-key01")
	sourceReviewed(t, db, teacher)
	a, b, c := snapshot(t, store, teacher), snapshot(t, store, student), snapshot(t, store, other)
	if len(a.Sources) < 5 || a.Digest != b.Digest || a.Epoch != 2 || len(c.Sources) != 0 {
		t.Fatal("class/status/publication selection")
	}
	if err := os.WriteFile("/evidence/semantic-sources-manifest.json", a.Manifest, 0644); err != nil {
		t.Fatal(err)
	}
	var n int
	if db.QueryRow("SELECT (SELECT COUNT(*) FROM document_chunks WHERE class_id=1)+(SELECT COUNT(*) FROM document_ocr_chunks WHERE class_id=1 AND revision=2)").Scan(&n) != nil || n != len(a.Sources) {
		t.Fatal("source omitted")
	}
	keys := []string{}
	for _, s := range a.Sources {
		keys = append(keys, s.Key)
	}
	verified, err := store.VerifySemanticSources(context.Background(), student, a, keys)
	if err != nil || len(verified) != len(keys) {
		t.Fatal("fresh source verification", err)
	}
	if out, err := store.VerifySemanticSources(context.Background(), other, a, keys); err == nil || out != nil {
		t.Fatal("cross-class source accepted")
	}
	if out, err := store.VerifySemanticSources(context.Background(), teacher, a, []string{keys[0], keys[0]}); err == nil || out != nil {
		t.Fatal("duplicate result accepted")
	}
}

func TestSemanticSourcesFullFreshnessAndPublishedPointer(t *testing.T) {
	db := epochDB(t, "sources_freshness", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "source-parsed-key01")
	input := sourceReviewed(t, db, teacher)
	old := snapshot(t, store, teacher)
	// An unpublished later revision is not a searchable source. Its contents
	// must not affect the manifest or cause latest_revision to replace head2.
	execSQL(t, db, "INSERT INTO document_ocr_revisions(document_id,class_id,revision,kind,body,pages,created_at) SELECT document_id,class_id,3,kind,body,pages,created_at FROM document_ocr_revisions WHERE document_id=91 AND revision=2")
	execSQL(t, db, "UPDATE document_ocr_heads SET latest_revision=3 WHERE document_id=91")
	if snapshot(t, store, teacher).Digest != old.Digest {
		t.Fatal("unpublished head polluted snapshot")
	}
	input.BaseRevision = 3
	input.Pages[0].Text = "教师已更新😀"
	if _, err := (&ocrreview.Store{DB: db, SemanticIndex: true}).Save(ctx, teacher, "91", "source-review-key02", input); err != nil {
		t.Fatal(err)
	}
	if out, err := store.VerifySemanticSources(ctx, teacher, old, nil); err == nil || out != nil {
		t.Fatal("published pointer change ignored")
	}
	current := snapshot(t, store, teacher)
	sourceParsed(t, db, "source-parsed-key02")
	if out, err := store.VerifySemanticSources(ctx, teacher, current, nil); err == nil || out != nil {
		t.Fatal("new source omitted from freshness")
	}
	current = snapshot(t, store, teacher)
	// A title affects the actual model input, even if an out-of-band writer
	// forgot to increment the source epoch. Full manifests still detect it.
	execSQL(t, db, "UPDATE documents SET title='变化后的标题' WHERE id=91")
	if out, err := store.VerifySemanticSources(ctx, teacher, current, nil); err == nil || out != nil {
		t.Fatal("input/title change ignored")
	}
}

func TestSemanticSourcesRejectDamagedBodyChunksAndOriginal(t *testing.T) {
	db := epochDB(t, "sources_corrupt", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	id := sourceParsed(t, db, "source-parsed-key01")
	var chunk uint64
	var quote, body string
	var raw []byte
	if db.QueryRow("SELECT id,quote FROM document_chunks WHERE document_id=? ORDER BY id LIMIT 1", id).Scan(&chunk, &quote) != nil {
		t.Fatal("chunk fixture")
	}
	if db.QueryRow("SELECT body,original_bytes FROM documents WHERE id=?", id).Scan(&body, &raw) != nil {
		t.Fatal("source fixture")
	}
	execSQL(t, db, "UPDATE document_chunks SET quote=REPEAT('坏',CHAR_LENGTH(quote)) WHERE id=?", chunk)
	if out, err := store.SemanticSnapshot(ctx, teacher); err == nil || len(out.Sources) != 0 {
		t.Fatal("polluted payload accepted")
	}
	execSQL(t, db, "UPDATE document_chunks SET quote=? WHERE id=?", quote, chunk)
	execSQL(t, db, "UPDATE documents SET body=REPEAT('错',CHAR_LENGTH(body)) WHERE id=?", id)
	if _, err := store.SemanticSnapshot(ctx, teacher); err == nil {
		t.Fatal("wrong body accepted")
	}
	execSQL(t, db, "UPDATE documents SET body=?,original_bytes=REPEAT('x',OCTET_LENGTH(original_bytes)) WHERE id=?", body, id)
	if _, err := store.SemanticSnapshot(ctx, teacher); err == nil {
		t.Fatal("wrong original accepted")
	}
	execSQL(t, db, "UPDATE documents SET original_bytes=? WHERE id=?", raw, id)
	snapshot(t, store, teacher)
	execSQL(t, db, "DELETE FROM document_chunks WHERE id=?", chunk)
	if _, err := store.SemanticSnapshot(ctx, teacher); err == nil {
		t.Fatal("missing chunk silently omitted")
	}
}

func TestSemanticSourcesReauthorizeAfterExternalWork(t *testing.T) {
	db := epochDB(t, "sources_auth", 9)
	teacher, student, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "source-parsed-key01")
	old := snapshot(t, store, student)
	for _, change := range []struct{ bad, restore string }{
		{"UPDATE sessions SET revoked=1 WHERE user_id=2", "UPDATE sessions SET revoked=0 WHERE user_id=2"},
		{"UPDATE users SET enabled=0 WHERE id=2", "UPDATE users SET enabled=1 WHERE id=2"},
		{"UPDATE sessions SET version=2 WHERE user_id=2", "UPDATE sessions SET version=1 WHERE user_id=2"},
		{"UPDATE users SET security_version=2 WHERE id=2", "UPDATE users SET security_version=1 WHERE id=2"},
		{"UPDATE class_memberships SET active=0 WHERE user_id=2", "UPDATE class_memberships SET active=1 WHERE user_id=2"},
		{"UPDATE sessions SET class_id=2 WHERE user_id=2", "UPDATE sessions SET class_id=1 WHERE user_id=2"},
		{"INSERT INTO class_memberships(user_id,class_id) VALUES(2,2)", "DELETE FROM class_memberships WHERE user_id=2 AND class_id=2"},
	} {
		execSQL(t, db, change.bad)
		out, err := store.VerifySemanticSources(ctx, student, old, nil)
		if !errors.Is(err, identity.ErrUnauthenticated) || out != nil {
			t.Fatal("stale principal accepted", err)
		}
		execSQL(t, db, change.restore)
	}
	student.ExpiresAt = time.Now().UTC().Add(-time.Second).Format("2006-01-02T15:04:05.000Z")
	if _, err := store.SemanticSnapshot(ctx, student); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatal("expired credential", err)
	}
	snapshot(t, store, teacher)
	// Schema8 cannot accidentally claim an empty semantic index.
	legacy := epochDB(t, "sources_default8", 8)
	legacyTeacher, _, _ := sourcePrincipals(t, legacy)
	if _, err := (&mysqlstore.Store{DB: legacy}).SemanticSnapshot(ctx, legacyTeacher); err == nil {
		t.Fatal("missing migration9 accepted")
	}
}
