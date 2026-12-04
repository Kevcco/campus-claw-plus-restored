//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func acceptedJob(t *testing.T, raw []byte) string {
	t.Helper()
	var a semantic.Accepted
	if json.Unmarshal(raw, &a) != nil || !semantic.ValidAccepted(raw, a.JobID) {
		t.Fatal("invalid accepted snapshot")
	}
	return a.JobID
}
func semanticCount(t *testing.T, db *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	if db.QueryRow(query, args...).Scan(&n) != nil {
		t.Fatal("count fixture")
	}
	return n
}

func TestSemanticManagementConcurrentOriginalReceiptAndRefresh(t *testing.T) {
	db := epochDB(t, "management_concurrent", 9)
	teacher, student, other := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	var wg sync.WaitGroup
	results := make(chan []byte, 20)
	failures := make(chan error, 20)
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			raw, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
			results <- raw
			failures <- err
		}()
	}
	wg.Wait()
	close(results)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	var original []byte
	for raw := range results {
		if original == nil {
			original = raw
		}
		if !bytes.Equal(original, raw) {
			t.Fatal("different original receipts")
		}
	}
	id := acceptedJob(t, original)
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_index_jobs") != 1 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_rebuild_keys") != 1 {
		t.Fatal("duplicate jobs/keys")
	}
	status, err := (&mysqlstore.Store{DB: db}).GetSemanticIndexStatus(ctx, teacher, id)
	if err != nil || status.State != "empty" || status.Job == nil || status.Job.ID != id || status.Job.State != "queued" {
		t.Fatal("refresh status", err)
	}
	snapshot, _ := json.Marshal(status)
	if os.WriteFile("/evidence/semantic-management-status.json", snapshot, 0644) != nil || os.WriteFile("/evidence/semantic-management-accepted.json", original, 0644) != nil {
		t.Fatal("evidence export")
	}
	if _, err = store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{Force: true}); !errors.Is(err, semantic.ErrIdempotencyConflict) {
		t.Fatal("same key different payload", err)
	}
	if _, err = store.RebuildSemanticIndex(ctx, student, "management-key002", semantic.RebuildInput{}); !errors.Is(err, identity.ErrForbidden) {
		t.Fatal("student rebuild", err)
	}
	if _, err = store.GetSemanticIndexStatus(ctx, student, id); !errors.Is(err, identity.ErrForbidden) {
		t.Fatal("student status", err)
	}
	if _, err = store.GetSemanticIndexStatus(ctx, other, id); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("cross-class status", err)
	}
	execSQL(t, db, "UPDATE sessions SET revoked=1 WHERE user_id=1")
	if raw, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{}); !errors.Is(err, identity.ErrUnauthenticated) || raw != nil {
		t.Fatal("old session replayed", err)
	}
}

func TestSemanticManagementActiveClassDeduplicatesDifferentTeachers(t *testing.T) {
	db := epochDB(t, "management_active", 9)
	teacher, _, other := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	execSQL(t, db, "INSERT INTO users(id,username,password_hash,role) VALUES(4,'management_teacher','unusable','teacher')")
	execSQL(t, db, "INSERT INTO class_memberships VALUES(4,1,1)")
	p := teacher
	p.UserID = "4"
	p.SessionID = strings.Repeat("4", 32)
	execSQL(t, db, "INSERT INTO sessions(id,user_id,class_id,version,security_version,refresh_hash,refresh_expires) VALUES(?,4,1,1,1,UNHEX(SHA2(?,256)),UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)", p.SessionID, p.SessionID)
	a, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
	if err != nil {
		t.Fatal(err)
	}
	b, err := store.RebuildSemanticIndex(ctx, p, "management-key002", semantic.RebuildInput{Force: true})
	if err != nil || !bytes.Equal(a, b) {
		t.Fatal("active class not shared", err)
	}
	c, err := store.RebuildSemanticIndex(ctx, other, "management-key001", semantic.RebuildInput{})
	if err != nil || acceptedJob(t, a) == acceptedJob(t, c) {
		t.Fatal("class jobs collided", err)
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_index_jobs") != 2 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_rebuild_keys") != 3 {
		t.Fatal("intent count")
	}
	foreign := acceptedJob(t, c)
	if _, err = store.RebuildSemanticIndex(ctx, p, "management-key003", semantic.RebuildInput{RetryJobID: &foreign}); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("foreign retry", err)
	}
	// Dependency corruption must not precede an addressed resource's class
	// authorization or turn a foreign/missing job into a different status.
	id := sourceParsed(t, db, "management-source-01")
	var body string
	if db.QueryRow("SELECT body FROM documents WHERE id=?", id).Scan(&body) != nil {
		t.Fatal("source fixture")
	}
	execSQL(t, db, "UPDATE documents SET body=REPEAT('坏',CHAR_LENGTH(body)) WHERE id=?", id)
	if _, err = store.GetSemanticIndexStatus(ctx, p, foreign); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("foreign resource lost precedence over corrupt source", err)
	}
	execSQL(t, db, "UPDATE documents SET body=? WHERE id=?", body, id)
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=JSON_OBJECT()")
	if _, err = store.RebuildSemanticIndex(ctx, p, "management-key004", semantic.RebuildInput{RetryJobID: &foreign}); !errors.Is(err, identity.ErrNotFound) {
		t.Fatal("foreign retry lost precedence over corrupt profile", err)
	}
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=?", semantic.ProfileIdentity())
}

func TestSemanticManagementRollbackKeepsIntentAndReceiptAtomic(t *testing.T) {
	db := epochDB(t, "management_rollback", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	for _, point := range []string{"rebuild-job", "rebuild-receipt"} {
		store.SemanticHook = func(stage string) error {
			if stage == point {
				return errors.New("controlled intent rollback")
			}
			return nil
		}
		if raw, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{}); err == nil || raw != nil {
			t.Fatal("failure accepted")
		}
		for _, table := range []string{"semantic_index_jobs", "semantic_rebuild_keys", "semantic_profiles", "semantic_source_epochs"} {
			if semanticCount(t, db, "SELECT COUNT(*) FROM "+table) != 0 {
				t.Fatal("partial intent", table)
			}
		}
	}
	store.SemanticHook = nil
	a, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
	if err != nil || acceptedJob(t, a) == "" {
		t.Fatal("restore", err)
	}
}

func TestSemanticManagementExplicitRetryPreservesFailedJobAndReceipt(t *testing.T) {
	db := epochDB(t, "management_retry", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	a, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
	if err != nil {
		t.Fatal(err)
	}
	first := acceptedJob(t, a)
	execSQL(t, db, "UPDATE semantic_index_jobs SET state='failed',failure_reason='worker_interrupted' WHERE id=?", first)
	replay, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
	if err != nil || !bytes.Equal(a, replay) {
		t.Fatal("failed original receipt changed", err)
	}
	b, err := store.RebuildSemanticIndex(ctx, teacher, "management-key002", semantic.RebuildInput{RetryJobID: &first})
	if err != nil || acceptedJob(t, b) == first {
		t.Fatal("explicit retry did not create new job", err)
	}
	second := acceptedJob(t, b)
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_index_jobs WHERE id=? AND retry_of=? AND state='queued'", second, first) != 1 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_index_jobs WHERE id=? AND state='failed'", first) != 1 {
		t.Fatal("old failure erased")
	}
	if _, err = store.RebuildSemanticIndex(ctx, teacher, "management-key003", semantic.RebuildInput{RetryJobID: &second}); !errors.Is(err, identity.ErrConflict) {
		t.Fatal("active job accepted as failed retry", err)
	}
	status, err := store.GetSemanticIndexStatus(ctx, teacher, first)
	if err != nil || status.Job == nil || !status.Job.CanRetry || status.Job.State != "failed" {
		t.Fatal("old failed status", err)
	}
}

func TestSemanticManagementVerifiedHeadReuseForceAndLag(t *testing.T) {
	db := epochDB(t, "management_reuse", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	index := indexFixture(t, db, teacher)
	a, err := store.RebuildSemanticIndex(ctx, teacher, "management-key001", semantic.RebuildInput{})
	if err != nil || acceptedJob(t, a) != "1" || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_index_jobs") != 1 {
		t.Fatal("complete index not reused", err)
	}
	b, err := store.RebuildSemanticIndex(ctx, teacher, "management-key002", semantic.RebuildInput{Force: true})
	if err != nil || acceptedJob(t, b) == "1" {
		t.Fatal("force did not make intent", err)
	}
	status, err := store.GetSemanticIndexStatus(ctx, teacher, "")
	if err != nil || status.State != "ready" || status.Version == nil || *status.Version != index.Version || status.Job == nil || status.Job.ID != acceptedJob(t, b) {
		t.Fatal("force removed prior head", err)
	}
	execSQL(t, db, "UPDATE semantic_index_jobs SET state='failed',failure_reason='model_unavailable' WHERE id=?", acceptedJob(t, b))
	sourceParsed(t, db, "management-source-02")
	status, err = store.GetSemanticIndexStatus(ctx, teacher, "")
	if err != nil || status.State != "lagging" {
		t.Fatal("new source not lagging", err)
	}
	c, err := store.RebuildSemanticIndex(ctx, teacher, "management-key003", semantic.RebuildInput{})
	if err != nil || acceptedJob(t, c) == "1" || acceptedJob(t, c) == acceptedJob(t, b) {
		t.Fatal("lagging index reused", err)
	}
}
