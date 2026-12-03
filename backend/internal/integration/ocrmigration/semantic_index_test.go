//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

// Synthetic unit vectors below prove storage/auth/integrity behavior only.
// This fixture deliberately does not claim real embedding or C3 quality.
func indexFixture(t *testing.T, db *sql.DB, p identity.Principal) semantic.Index {
	t.Helper()
	store := &mysqlstore.Store{DB: db}
	sourceParsed(t, db, "index-source-key001")
	sourceReviewed(t, db, p)
	snapshot := snapshot(t, store, p)
	profile, _ := hex.DecodeString(semantic.ProfileID)
	execSQL(t, db, "INSERT INTO semantic_profiles(profile_id,identity_json,dimensions) VALUES(?,?,4096)", profile, semantic.ProfileIdentity())
	id, e := semantic.GenerationID(snapshot, strings.Repeat("a", 32))
	if e != nil {
		t.Fatal(e)
	}
	generation, _ := hex.DecodeString(id)
	digest, _ := hex.DecodeString(snapshot.Digest)
	execSQL(t, db, "INSERT INTO semantic_generations VALUES(?,?,?,?,?,?,'complete',UTC_TIMESTAMP(3))", generation, p.ClassID, profile, snapshot.Epoch, digest, len(snapshot.Sources))
	execSQL(t, db, "INSERT INTO semantic_index_jobs(id,class_id,created_by,profile_id,generation_id,state,processed,source_count,execution_epoch,created_at,updated_at) VALUES(1,?,?,?,?,'succeeded',?,?,1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))", p.ClassID, p.UserID, profile, generation, len(snapshot.Sources), len(snapshot.Sources))
	raw := make([]byte, semantic.VectorBytes)
	binary.LittleEndian.PutUint32(raw, 0x3f800000)
	vectorDigest := sha256.Sum256(raw)
	for _, s := range snapshot.Sources {
		key, _ := hex.DecodeString(s.Key)
		input, _ := hex.DecodeString(s.InputDigest)
		quote, _ := hex.DecodeString(s.QuoteDigest)
		attempt := key[:16]
		execSQL(t, db, "INSERT INTO semantic_embedding_attempts VALUES(?,1,?,?,1,?,?,'settled')", attempt, p.ClassID, profile, key, input)
		kind := "ocr"
		var document string
		var chunk, version, revision, ordinal any
		if c := s.Citation.Parsed; c != nil {
			kind = "parsed"
			document = c.ID
			chunk = c.ChunkID
			version = c.Version
		} else {
			c := s.Citation.OCR
			document = c.DocumentID
			revision = c.Revision
			ordinal = s.Ordinal
		}
		execSQL(t, db, "INSERT INTO semantic_vector_artifacts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", p.ClassID, profile, key, input, quote, document, kind, chunk, version, revision, ordinal, attempt, raw, vectorDigest[:])
		execSQL(t, db, "INSERT INTO semantic_generation_items VALUES(?,?,?,?,?)", generation, p.ClassID, profile, key, input)
	}
	execSQL(t, db, "INSERT INTO semantic_index_heads VALUES(?,?,?)", p.ClassID, generation, profile)
	index, err := store.LoadSemanticIndex(context.Background(), p)
	if err != nil {
		t.Fatal(err)
	}
	return index
}

func TestSemanticIndexLoadsOnlyCompleteAuthorizedArtifacts(t *testing.T) {
	db := epochDB(t, "index_valid", 9)
	teacher, student, other := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	index := indexFixture(t, db, teacher)
	ctx := context.Background()
	if len(index.Candidates) != len(index.Snapshot.Sources) || len(index.Candidates) < 5 {
		t.Fatal("incomplete source set")
	}
	for i, c := range index.Candidates {
		if c.Key != index.Snapshot.Sources[i].Key || len(c.Vector) != semantic.Dimensions {
			t.Fatal("order/shape")
		}
	}
	got, err := store.LoadSemanticIndex(ctx, student)
	if err != nil || got.Version != index.Version {
		t.Fatal("student authorized index", err)
	}
	if out, err := store.LoadSemanticIndex(ctx, other); !errors.Is(err, semantic.ErrIndexLag) || len(out.Candidates) != 0 {
		t.Fatal("other class index leaked")
	}
	keys := []string{index.Candidates[0].Key}
	items, err := store.VerifySemanticIndex(ctx, student, index, keys)
	if err != nil || len(items) != 1 {
		t.Fatal("persistent citation", err)
	}
}

func TestSemanticIndexRejectsCorruptUnsettledAndPartialArtifacts(t *testing.T) {
	db := epochDB(t, "index_corrupt", 9)
	teacher, _, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	index := indexFixture(t, db, teacher)
	ctx := context.Background()
	key, _ := hex.DecodeString(index.Candidates[0].Key)
	var raw, digest, quote []byte
	if db.QueryRow("SELECT vector_bytes,vector_digest,quote_digest FROM semantic_vector_artifacts WHERE source_key=?", key).Scan(&raw, &digest, &quote) != nil {
		t.Fatal("artifact fixture")
	}
	expectFailure := func() {
		t.Helper()
		if out, err := store.LoadSemanticIndex(ctx, teacher); err == nil || len(out.Candidates) != 0 {
			t.Fatal("damaged artifact/head accepted")
		}
	}
	bad := append([]byte{}, raw...)
	binary.LittleEndian.PutUint32(bad, 0x7fc00000)
	badDigest := sha256.Sum256(bad)
	execSQL(t, db, "UPDATE semantic_vector_artifacts SET vector_bytes=?,vector_digest=? WHERE source_key=?", bad, badDigest[:], key)
	expectFailure()
	execSQL(t, db, "UPDATE semantic_vector_artifacts SET vector_bytes=?,vector_digest=? WHERE source_key=?", raw, digest, key)
	execSQL(t, db, "UPDATE semantic_embedding_attempts SET state='failed' WHERE source_key=?", key)
	expectFailure()
	execSQL(t, db, "UPDATE semantic_embedding_attempts SET state='settled' WHERE source_key=?", key)
	execSQL(t, db, "UPDATE semantic_vector_artifacts SET quote_digest=UNHEX(REPEAT('00',32)) WHERE source_key=?", key)
	expectFailure()
	execSQL(t, db, "UPDATE semantic_vector_artifacts SET quote_digest=? WHERE source_key=?", quote, key)
	execSQL(t, db, "UPDATE semantic_generations SET state='staging'")
	expectFailure()
	execSQL(t, db, "UPDATE semantic_generations SET state='complete'")
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=JSON_OBJECT()")
	expectFailure()
	execSQL(t, db, "UPDATE semantic_profiles SET identity_json=?", semantic.ProfileIdentity())
	if _, err := store.LoadSemanticIndex(ctx, teacher); err != nil {
		t.Fatal("restore", err)
	}
	execSQL(t, db, "DELETE FROM semantic_generation_items WHERE source_key=?", key)
	expectFailure()
}

func TestSemanticIndexRechecksHeadAndWholeManifestAfterModel(t *testing.T) {
	db := epochDB(t, "index_fresh", 9)
	teacher, student, _ := sourcePrincipals(t, db)
	store := &mysqlstore.Store{DB: db}
	index := indexFixture(t, db, teacher)
	ctx := context.Background()
	profile, _ := hex.DecodeString(semantic.ProfileID)
	oldID, _ := hex.DecodeString(index.Version)
	newVersion, e := semantic.GenerationID(index.Snapshot, strings.Repeat("b", 32))
	if e != nil {
		t.Fatal(e)
	}
	newID, _ := hex.DecodeString(newVersion)
	execSQL(t, db, "INSERT INTO semantic_generations SELECT ?,class_id,profile_id,source_epoch,source_digest,source_count,state,created_at FROM semantic_generations WHERE generation_id=?", newID, oldID)
	execSQL(t, db, "INSERT INTO semantic_generation_items SELECT ?,class_id,profile_id,source_key,input_digest FROM semantic_generation_items WHERE generation_id=?", newID, oldID)
	execSQL(t, db, "UPDATE semantic_index_heads SET generation_id=? WHERE class_id=1 AND profile_id=?", newID, profile)
	if out, err := store.VerifySemanticIndex(ctx, student, index, nil); !errors.Is(err, semantic.ErrIndexLag) || out != nil {
		t.Fatal("replaced head returned old result")
	}
	current, err := store.LoadSemanticIndex(ctx, student)
	if err != nil {
		t.Fatal(err)
	}
	sourceParsed(t, db, "index-source-key002")
	if out, err := store.LoadSemanticIndex(ctx, student); !errors.Is(err, semantic.ErrIndexLag) || len(out.Candidates) != 0 {
		t.Fatal("new source omitted")
	}
	if out, err := store.VerifySemanticIndex(ctx, student, current, nil); !errors.Is(err, semantic.ErrIndexLag) || out != nil {
		t.Fatal("stale manifest returned result")
	}
	execSQL(t, db, "UPDATE sessions SET revoked=1 WHERE user_id=2")
	if _, err := store.VerifySemanticIndex(ctx, student, current, nil); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatal("revoked model response", err)
	}
}

func TestSemanticIndexQueryQuotaPersistsAcrossClassesAndConcurrency(t *testing.T) {
	db := epochDB(t, "index_quota", 9)
	teacher, student, _ := sourcePrincipals(t, db)
	ctx := context.Background()
	store := &mysqlstore.Store{DB: db}
	var wg sync.WaitGroup
	outcomes := make(chan error, 35)
	for i := 0; i < 35; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); outcomes <- store.AdmitSemanticQuery(ctx, teacher) }()
	}
	wg.Wait()
	close(outcomes)
	accepted, rejected := 0, 0
	for err := range outcomes {
		if err == nil {
			accepted++
			continue
		}
		var rate *semantic.RateError
		if !errors.As(err, &rate) || rate.Seconds < 1 || rate.Seconds > 60 {
			t.Fatal("quota failure", err)
		}
		rejected++
	}
	if accepted != 30 || rejected != 5 {
		t.Fatalf("quota admitted %d rejected %d", accepted, rejected)
	}
	var rate *semantic.RateError
	if err := (&mysqlstore.Store{DB: db}).AdmitSemanticQuery(ctx, teacher); !errors.As(err, &rate) {
		t.Fatal("new store reset quota", err)
	}
	execSQL(t, db, "INSERT INTO class_memberships VALUES(1,2,1)")
	execSQL(t, db, "UPDATE sessions SET class_id=2,version=2 WHERE user_id=1")
	teacher.ClassID = "2"
	teacher.SessionVersion = 2
	if err := store.AdmitSemanticQuery(ctx, teacher); !errors.As(err, &rate) {
		t.Fatal("class switch reset quota", err)
	}
	if err := store.AdmitSemanticQuery(ctx, student); err != nil {
		t.Fatal("different user shared quota", err)
	}
	execSQL(t, db, "UPDATE semantic_query_quota SET admitted_at=UTC_TIMESTAMP(3)-INTERVAL 60 SECOND WHERE user_id=1")
	if err := store.AdmitSemanticQuery(ctx, teacher); err != nil {
		t.Fatal("rolling boundary", err)
	}
	var count int
	if db.QueryRow("SELECT COUNT(*) FROM semantic_query_quota WHERE user_id=1").Scan(&count) != nil || count != 1 {
		t.Fatal("expired quota not replaced")
	}
	execSQL(t, db, "UPDATE class_memberships SET active=0 WHERE user_id=2")
	if err := store.AdmitSemanticQuery(ctx, student); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatal("unauthorized quota", err)
	}
	if db.QueryRow("SELECT COUNT(*) FROM semantic_query_quota WHERE user_id=2").Scan(&count) != nil || count != 1 {
		t.Fatal("unauthorized request consumed quota")
	}
}
