//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"errors"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func TestSemanticReuseAtomicBatchAndRollback(t *testing.T) {
	db := epochDB(t, "reuse_atomic", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "reuse-source-key001")
	sourceReviewed(t, db, teacher)
	enqueueBuild(t, store, teacher, "reuse-create-key001", semantic.RebuildInput{})
	initial := claimBuild(t, store)
	model := &buildModelFixture{}
	(&semantic.Builder{Repo: store, Model: model}).Execute(ctx, initial)
	if state, _ := buildJobState(t, db, initial.JobID); state != "succeeded" {
		t.Fatal("initial artifacts", state)
	}
	originalCalls := len(model.calls)
	attempts := semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts")
	enqueueBuild(t, store, teacher, "reuse-create-key002", semantic.RebuildInput{Force: true})
	next := claimBuild(t, store)
	reused, err := store.ReuseSemanticBuild(ctx, next)
	if err != nil || !reused {
		t.Fatal("complete artifact set not reused", reused, err)
	}
	if currentHead(t, db) != initial.Version || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=UNHEX(?)", next.Version) != len(next.Snapshot.Sources) || semanticCount(t, db, "SELECT processed FROM semantic_index_jobs WHERE id=?", next.JobID) != len(next.Snapshot.Sources) {
		t.Fatal("batch published early or counts differ")
	}
	if err = store.CompleteSemanticBuild(ctx, next); err != nil || currentHead(t, db) != next.Version {
		t.Fatal("final complete validation/publication", err)
	}
	enqueueBuild(t, store, teacher, "reuse-create-key003", semantic.RebuildInput{Force: true})
	rollback := claimBuild(t, store)
	sentinel := errors.New("rollback bulk association")
	store.SemanticHook = func(stage string) error {
		if stage == "build-reuse" {
			return sentinel
		}
		return nil
	}
	if reused, err = store.ReuseSemanticBuild(ctx, rollback); reused || !errors.Is(err, sentinel) {
		t.Fatal("hook failure was not atomic", reused, err)
	}
	store.SemanticHook = nil
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=UNHEX(?)", rollback.Version) != 0 || semanticCount(t, db, "SELECT processed FROM semantic_index_jobs WHERE id=?", rollback.JobID) != 0 || currentHead(t, db) != next.Version {
		t.Fatal("partial batch survived rollback")
	}
	last := rollback.Snapshot.Sources[len(rollback.Snapshot.Sources)-1]
	bad := buildBatch("unused").Artifacts[0]
	bad.Bytes[3] = 0x40
	execSQL(t, db, "UPDATE semantic_vector_artifacts SET vector_bytes=?,vector_digest=UNHEX(SHA2(?,256)) WHERE source_key=UNHEX(?)", bad.Bytes, bad.Bytes, last.Key)
	if reused, err = store.ReuseSemanticBuild(ctx, rollback); reused || !errors.Is(err, semantic.ErrInvalidVector) {
		t.Fatal("corrupt reuse accepted", reused, err)
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=UNHEX(?)", rollback.Version) != 0 || semanticCount(t, db, "SELECT processed FROM semantic_index_jobs WHERE id=?", rollback.JobID) != 0 {
		t.Fatal("corrupt last item caused partial writes")
	}
	if len(model.calls) != originalCalls || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts") != attempts {
		t.Fatal("batch created model calls or attempts")
	}
}

func TestSemanticReuseMissingAndChangedSources(t *testing.T) {
	db := epochDB(t, "reuse_missing", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "reuse-source-key011")
	enqueueBuild(t, store, teacher, "reuse-create-key011", semantic.RebuildInput{})
	initial := claimBuild(t, store)
	model := &buildModelFixture{}
	(&semantic.Builder{Repo: store, Model: model}).Execute(ctx, initial)
	sourceParsed(t, db, "reuse-source-key012")
	enqueueBuild(t, store, teacher, "reuse-create-key012", semantic.RebuildInput{Force: true})
	next := claimBuild(t, store)
	attempts := semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts")
	if reused, err := store.ReuseSemanticBuild(ctx, next); reused || err != nil {
		t.Fatal("missing artifact did not preserve ordinary path", reused, err)
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=UNHEX(?)", next.Version) != 0 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts") != attempts {
		t.Fatal("partial reuse wrote before complete validation")
	}
	wrong := next
	wrong.Epoch++
	if _, err := store.ReuseSemanticBuild(ctx, wrong); !errors.Is(err, semantic.ErrBuildLost) {
		t.Fatal("wrong epoch reused artifacts", err)
	}
	execSQL(t, db, "UPDATE semantic_source_epochs SET source_epoch=source_epoch+1 WHERE class_id=1")
	if _, err := store.ReuseSemanticBuild(ctx, next); !errors.Is(err, semantic.ErrIndexLag) {
		t.Fatal("changed source reused artifacts", err)
	}
	if currentHead(t, db) != initial.Version {
		t.Fatal("failed batch changed old head")
	}
}
