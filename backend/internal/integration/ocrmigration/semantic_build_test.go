//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"errors"
	"os"
	"sync"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

type buildModelFixture struct {
	calls  []semantic.EmbeddingRequest
	before func()
}

func buildBatch(attempt string) semantic.EmbeddingBatch {
	raw := make([]byte, semantic.VectorBytes)
	binary.LittleEndian.PutUint32(raw, 0x3f800000)
	return semantic.EmbeddingBatch{AttemptID: attempt, Artifacts: []semantic.EmbeddingArtifact{{Bytes: raw, Digest: sha256.Sum256(raw)}}, Usage: semantic.EmbeddingUsage{PromptTokens: 1, ProviderCostUSD: "1e-8", BudgetUnits: 1}}
}
func (m *buildModelFixture) Embed(ctx context.Context, in semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	m.calls = append(m.calls, in)
	if m.before != nil {
		m.before()
	}
	if err := ctx.Err(); err != nil {
		return semantic.EmbeddingBatch{}, err
	}
	return buildBatch(in.AttemptID), nil
}
func enqueueBuild(t *testing.T, store *mysqlstore.Store, p identity.Principal, key string, input semantic.RebuildInput) string {
	t.Helper()
	raw, err := store.RebuildSemanticIndex(context.Background(), p, key, input)
	if err != nil {
		t.Fatal(err)
	}
	return acceptedJob(t, raw)
}
func claimBuild(t *testing.T, store *mysqlstore.Store) semantic.BuildWork {
	t.Helper()
	w, err := store.ClaimSemanticBuild(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return w
}
func buildJobState(t *testing.T, db *sql.DB, id string) (string, string) {
	t.Helper()
	var state string
	var reason sql.NullString
	if db.QueryRow("SELECT state,failure_reason FROM semantic_index_jobs WHERE id=?", id).Scan(&state, &reason) != nil {
		t.Fatal("build state")
	}
	return state, reason.String
}
func currentHead(t *testing.T, db *sql.DB) string {
	t.Helper()
	var id string
	if db.QueryRow("SELECT LOWER(HEX(generation_id)) FROM semantic_index_heads WHERE class_id=1").Scan(&id) != nil {
		t.Fatal("head fixture")
	}
	return id
}

func TestSemanticBuildCompletePipelineAndExactArtifactReuse(t *testing.T) {
	db := epochDB(t, "build_complete", 9)
	teacher, student, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "build-source-key001")
	sourceReviewed(t, db, teacher)
	job := enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{})
	work := claimBuild(t, store)
	model := &buildModelFixture{}
	builder := semantic.Builder{Repo: store, Model: model}
	builder.Execute(ctx, work)
	state, _ := buildJobState(t, db, job)
	if state != "succeeded" || len(model.calls) != len(work.Snapshot.Sources) || currentHead(t, db) != work.Version {
		t.Fatal("complete publication", state, len(model.calls))
	}
	for i, call := range model.calls {
		if call.Purpose != "document" || len(call.Inputs) != 1 || call.Inputs[0] != work.Snapshot.Sources[i].Input() || call.ProfileID != semantic.ProfileID {
			t.Fatal("wrong source/profile/input")
		}
		if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts WHERE LOWER(HEX(attempt_id))=? AND state='settled'", call.AttemptID) != 1 {
			t.Fatal("settlement intent missing")
		}
	}
	index, err := store.LoadSemanticIndex(ctx, student)
	if err != nil || index.Version != work.Version || len(index.Candidates) != len(work.Snapshot.Sources) {
		t.Fatal("published generation unreadable", err)
	}
	status, err := store.GetSemanticIndexStatus(ctx, teacher, job)
	if err != nil {
		t.Fatal(err)
	}
	search, err := (&semantic.SearchService{Repo: store, Model: &buildModelFixture{}}).Search(ctx, student, "核", semantic.HybridMode, 10)
	if err != nil || len(search.Items) == 0 {
		t.Fatal("persisted OCR source search", err)
	}
	for name, value := range map[string]any{"semantic-build-status.json": status, "semantic-build-search.json": search} {
		raw, e := json.Marshal(value)
		if e != nil || os.WriteFile("/evidence/"+name, raw, 0644) != nil {
			t.Fatal("actual output export", e)
		}
	}
	force := enqueueBuild(t, store, teacher, "build-create-key002", semantic.RebuildInput{Force: true})
	second := claimBuild(t, store)
	builder.Execute(ctx, second)
	if state, _ = buildJobState(t, db, force); state != "succeeded" || len(model.calls) != len(work.Snapshot.Sources) || second.Version == work.Version || currentHead(t, db) != second.Version {
		t.Fatal("rebuild repaid or did not publish")
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generations WHERE state='complete'") != 2 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_vector_artifacts") != len(work.Snapshot.Sources) {
		t.Fatal("artifact/head history not retained")
	}
}

func TestSemanticBuildPlannedRestartRebindsIDAndRejectsOldAuthority(t *testing.T) {
	db := epochDB(t, "build_planned", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "build-source-key001")
	enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{})
	old := claimBuild(t, store)
	plan, err := store.PlanSemanticSource(ctx, old, old.Snapshot.Sources[0].Key)
	if err != nil {
		t.Fatal(err)
	}
	wrong := old
	wrong.Epoch++
	if err = store.HeartbeatSemanticBuild(ctx, wrong); !errors.Is(err, semantic.ErrBuildLost) {
		t.Fatal("wrong execution epoch kept lease", err)
	}
	execSQL(t, db, "UPDATE semantic_index_jobs SET lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", old.JobID)
	work := claimBuild(t, store)
	if work.Epoch != old.Epoch+1 || work.Owner == old.Owner || work.Version != old.Version {
		t.Fatal("restart lease identity")
	}
	current, err := store.PlanSemanticSource(ctx, work, plan.Source.Key)
	if err != nil || current.AttemptID != plan.AttemptID {
		t.Fatal("unsent attempt ID changed", err)
	}
	for _, action := range []func() error{func() error { return store.HeartbeatSemanticBuild(ctx, old) }, func() error { return store.DispatchSemanticSource(ctx, old, plan) }, func() error { return store.SaveSemanticSource(ctx, old, plan, buildBatch(plan.AttemptID)) }, func() error { return store.CompleteSemanticBuild(ctx, old) }, func() error { return store.FailSemanticBuild(ctx, old, "internal_failure") }} {
		if err = action(); !errors.Is(err, semantic.ErrBuildLost) {
			t.Fatal("old authority accepted", err)
		}
	}
	model := &buildModelFixture{}
	(&semantic.Builder{Repo: store, Model: model}).Execute(ctx, work)
	if state, _ := buildJobState(t, db, work.JobID); state != "succeeded" || model.calls[0].AttemptID != plan.AttemptID {
		t.Fatal("planned recovery did not finish")
	}
}

func TestSemanticBuildDispatchedCrashFailsUntilExplicitTeacherRetry(t *testing.T) {
	db := epochDB(t, "build_dispatched", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "build-source-key001")
	first := enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{})
	work := claimBuild(t, store)
	plan, err := store.PlanSemanticSource(ctx, work, work.Snapshot.Sources[0].Key)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.DispatchSemanticSource(ctx, work, plan); err != nil {
		t.Fatal(err)
	}
	execSQL(t, db, "UPDATE semantic_index_jobs SET lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", first)
	if _, err = store.ClaimSemanticBuild(ctx); !errors.Is(err, semantic.ErrNoBuild) {
		t.Fatal("unresolved dispatch reclaimed", err)
	}
	if state, reason := buildJobState(t, db, first); state != "failed" || reason != "worker_interrupted" {
		t.Fatal("dispatched restart did not persist failure", state, reason)
	}
	if _, err = store.ClaimSemanticBuild(ctx); !errors.Is(err, semantic.ErrNoBuild) {
		t.Fatal("failed build automatically retried")
	}
	second := enqueueBuild(t, store, teacher, "build-create-key002", semantic.RebuildInput{RetryJobID: &first})
	next := claimBuild(t, store)
	model := &buildModelFixture{}
	(&semantic.Builder{Repo: store, Model: model}).Execute(ctx, next)
	if state, _ := buildJobState(t, db, second); state != "succeeded" || model.calls[0].AttemptID == plan.AttemptID {
		t.Fatal("explicit retry identity")
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts WHERE LOWER(HEX(attempt_id))=? AND state='dispatched'", plan.AttemptID) != 1 {
		t.Fatal("old unresolved attempt erased")
	}
}

func TestSemanticBuildArtifactAndHeadFailuresRollbackAtomically(t *testing.T) {
	db := epochDB(t, "build_rollback", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	prior := indexFixture(t, db, teacher)
	sourceParsed(t, db, "build-new-source01")
	enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{Force: true})
	work := claimBuild(t, store)
	plan, err := store.PlanSemanticSource(ctx, work, work.Snapshot.Sources[0].Key)
	if err != nil || plan.Reused {
		t.Fatal("new source fixture", err)
	}
	if err = store.DispatchSemanticSource(ctx, work, plan); err != nil {
		t.Fatal(err)
	}
	store.SemanticHook = func(stage string) error {
		if stage == "build-artifact" {
			return errors.New("controlled settled result rollback")
		}
		return nil
	}
	if err = store.SaveSemanticSource(ctx, work, plan, buildBatch(plan.AttemptID)); err == nil {
		t.Fatal("artifact rollback fixture accepted")
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_vector_artifacts WHERE LOWER(HEX(source_key))=?", plan.Source.Key) != 0 || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts WHERE LOWER(HEX(attempt_id))=? AND state='dispatched'", plan.AttemptID) != 1 {
		t.Fatal("partial artifact settlement")
	}
	store.SemanticHook = nil
	if err = store.SaveSemanticSource(ctx, work, plan, buildBatch(plan.AttemptID)); err != nil {
		t.Fatal(err)
	}
	for _, source := range work.Snapshot.Sources {
		plan, err = store.PlanSemanticSource(ctx, work, source.Key)
		if err != nil {
			t.Fatal(err)
		}
		if !plan.Reused {
			if err = store.DispatchSemanticSource(ctx, work, plan); err != nil {
				t.Fatal(err)
			}
			if err = store.SaveSemanticSource(ctx, work, plan, buildBatch(plan.AttemptID)); err != nil {
				t.Fatal(err)
			}
		}
	}
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=JSON_OBJECT()")
	if err = store.CompleteSemanticBuild(ctx, work); !errors.Is(err, semantic.ErrIndexLag) || currentHead(t, db) != prior.Version {
		t.Fatal("changed profile published", err)
	}
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=?", semantic.ProfileIdentity())
	store.SemanticHook = func(stage string) error {
		if stage == "build-head" {
			return errors.New("controlled head rollback")
		}
		return nil
	}
	if err = store.CompleteSemanticBuild(ctx, work); err == nil {
		t.Fatal("head rollback fixture accepted")
	}
	if currentHead(t, db) != prior.Version || semanticCount(t, db, "SELECT COUNT(*) FROM semantic_generations WHERE LOWER(HEX(generation_id))=? AND state='staging'", work.Version) != 1 {
		t.Fatal("partial complete/head publication")
	}
	store.SemanticHook = nil
	if err = store.CompleteSemanticBuild(ctx, work); err != nil || currentHead(t, db) != work.Version {
		t.Fatal("head restore", err)
	}
	if err = store.CompleteSemanticBuild(ctx, work); !errors.Is(err, semantic.ErrBuildLost) {
		t.Fatal("terminal build republished", err)
	}
}

func TestSemanticBuildSourceChangesDuringModelStopPublication(t *testing.T) {
	db := epochDB(t, "build_changed", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	prior := indexFixture(t, db, teacher)
	sourceParsed(t, db, "build-new-source01")
	job := enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{Force: true})
	work := claimBuild(t, store)
	model := &buildModelFixture{}
	model.before = func() { model.before = nil; sourceParsed(t, db, "build-new-source02") }
	// This write takes the same class epoch lock. It would time out if the
	// model callback ran inside a transaction holding that lock.
	(&semantic.Builder{Repo: store, Model: model}).Execute(ctx, work)
	if state, reason := buildJobState(t, db, job); state != "failed" || reason != "index_changed" || len(model.calls) != 1 || currentHead(t, db) != prior.Version {
		t.Fatal("stale model publication", state, reason, len(model.calls))
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_vector_artifacts WHERE LOWER(HEX(source_key))=?", work.Snapshot.Sources[0].Key) != 0 {
		t.Fatal("stale artifact published")
	}
}

func TestSemanticBuildEmptyGenerationAndConcurrentClaim(t *testing.T) {
	db := epochDB(t, "build_empty", 9)
	teacher, student, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	job := enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{})
	var wg sync.WaitGroup
	works := make(chan semantic.BuildWork, 2)
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); w, e := store.ClaimSemanticBuild(ctx); works <- w; errs <- e }()
	}
	wg.Wait()
	close(works)
	close(errs)
	n := 0
	for err := range errs {
		if err == nil {
			n++
		} else if !errors.Is(err, semantic.ErrNoBuild) {
			t.Fatal(err)
		}
	}
	if n != 1 {
		t.Fatal("same job claimed twice")
	}
	var work semantic.BuildWork
	for w := range works {
		if w.JobID != "" {
			work = w
		}
	}
	(&semantic.Builder{Repo: store}).Execute(ctx, work)
	if state, _ := buildJobState(t, db, job); state != "succeeded" || len(work.Snapshot.Sources) != 0 {
		t.Fatal("empty complete generation")
	}
	out, err := (&semantic.SearchService{Repo: store}).Search(ctx, student, "课程", semantic.VectorMode, 1)
	if err != nil || out.Items == nil || len(out.Items) != 0 {
		t.Fatal("empty index called model", err)
	}
}

func TestSemanticBuildSettledWithoutArtifactCannotBeRecomputed(t *testing.T) {
	db := epochDB(t, "build_missing", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	ctx := context.Background()
	sourceParsed(t, db, "build-source-key001")
	job := enqueueBuild(t, store, teacher, "build-create-key001", semantic.RebuildInput{})
	work := claimBuild(t, store)
	plan, err := store.PlanSemanticSource(ctx, work, work.Snapshot.Sources[0].Key)
	if err != nil {
		t.Fatal(err)
	}
	execSQL(t, db, "UPDATE semantic_embedding_attempts SET state='settled' WHERE LOWER(HEX(attempt_id))=?", plan.AttemptID)
	execSQL(t, db, "UPDATE semantic_index_jobs SET lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", job)
	if _, err = store.ClaimSemanticBuild(ctx); !errors.Is(err, semantic.ErrNoBuild) {
		t.Fatal("missing settled artifact reclaimed", err)
	}
	if state, reason := buildJobState(t, db, job); state != "failed" || reason != "worker_interrupted" {
		t.Fatal("missing settled artifact not failed")
	}
	if semanticCount(t, db, "SELECT COUNT(*) FROM semantic_embedding_attempts") != 1 {
		t.Fatal("missing artifact created new paid attempt")
	}
}
