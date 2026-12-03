package mysqlstore

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"strconv"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
 "github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/sourceepoch"
)

func semanticHex(value string, size int) []byte {
	raw, err := hex.DecodeString(value)
	if err != nil || len(raw) != size {
		return nil
	}
	return raw
}
func semanticNonce() (string, error) {
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", identity.ErrUnavailable
	}
	return hex.EncodeToString(nonce[:]), nil
}

func (s *Store) semanticBuildTX(ctx context.Context, class string, fn func(context.Context, *sql.Tx) error) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	id, err := strconv.ParseUint(class, 10, 63)
	if err != nil || id == 0 {
		return identity.ErrUnavailable
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return documentError(ctx, err)
	}
	defer tx.Rollback()
	if err = sourceepoch.Lock(ctx, tx, id); err != nil {
		return documentError(ctx, err)
	}
	if err = fn(ctx, tx); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return identity.ErrTimeout
	}
	return nil
}

func failBuildTX(ctx context.Context, tx *sql.Tx, job, generation, reason string) error {
	if !semantic.ValidFailure(reason) {
		return identity.ErrInvalid
	}
	if _, err := tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET state='failed',failure_reason=?,worker_owner=NULL,lease_until=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND state IN ('queued','running')", reason, job); err != nil {
		return documentError(ctx, err)
	}
	if generation != "" {
		if _, err := tx.ExecContext(ctx, "UPDATE semantic_generations SET state='failed' WHERE generation_id=? AND state='staging'", semanticHex(generation, 32)); err != nil {
			return documentError(ctx, err)
		}
	}
	return nil
}

func (s *Store) ClaimSemanticBuild(ctx context.Context) (semantic.BuildWork, error) {
	lookup, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	var id, class string
	err := s.DB.QueryRowContext(lookup, "SELECT id,class_id FROM semantic_index_jobs WHERE state='queued' OR (state='running' AND lease_until<=UTC_TIMESTAMP(3)) ORDER BY id LIMIT 1").Scan(&id, &class)
	if errors.Is(err, sql.ErrNoRows) {
		return semantic.BuildWork{}, semantic.ErrNoBuild
	}
	if err != nil {
		return semantic.BuildWork{}, documentError(ctx, err)
	}
	owner, err := semanticNonce()
	if err != nil {
		return semantic.BuildWork{}, err
	}
	var out semantic.BuildWork
	claimed := false
	err = s.semanticBuildTX(ctx, class, func(ctx context.Context, tx *sql.Tx) error {
		var state string
		var epoch uint64
		var generation, profile []byte
		var lease sql.NullTime
		var now time.Time
		e := tx.QueryRowContext(ctx, "SELECT state,execution_epoch,generation_id,profile_id,lease_until,UTC_TIMESTAMP(3) FROM semantic_index_jobs WHERE id=? AND class_id=? FOR UPDATE", id, class).Scan(&state, &epoch, &generation, &profile, &lease, &now)
		if e != nil {
			return documentError(ctx, e)
		}
		if state != "queued" && (state != "running" || !lease.Valid || lease.Time.After(now)) {
			return nil
		}
		version := hex.EncodeToString(generation)
		if hex.EncodeToString(profile) != semantic.ProfileID {
			return failBuildTX(ctx, tx, id, version, "internal_failure")
		}
		var identityJSON []byte
		var dimensions int
		if e = tx.QueryRowContext(ctx, "SELECT identity_json,dimensions FROM semantic_profiles WHERE profile_id=?", profile).Scan(&identityJSON, &dimensions); e != nil {
			return documentError(ctx, e)
		}
		if dimensions != 4096 || !semantic.ValidProfileIdentity(identityJSON) {
			return failBuildTX(ctx, tx, id, version, "source_invalid")
		}
		var uncertain int
		if e = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM semantic_embedding_attempts t WHERE t.job_id=? AND
 (t.state IN ('dispatched','failed') OR (t.state='settled' AND NOT EXISTS(SELECT 1 FROM semantic_vector_artifacts a WHERE a.attempt_id=t.attempt_id AND a.class_id=t.class_id AND a.profile_id=t.profile_id AND a.source_key=t.source_key AND a.input_digest=t.input_digest)))`, id).Scan(&uncertain); e != nil {
			return documentError(ctx, e)
		}
		if uncertain > 0 {
			return failBuildTX(ctx, tx, id, version, "worker_interrupted")
		}
		snapshot, e := semanticSources(ctx, tx, identity.Principal{ClassID: class, Role: "teacher"})
		if e != nil {
			if errors.Is(e, identity.ErrTimeout) {
				return e
			}
			return failBuildTX(ctx, tx, id, version, "source_invalid")
		}
		if len(generation) == 0 {
			nonce, e := semanticNonce()
			if e != nil {
				return e
			}
			version, e = semantic.GenerationID(snapshot, nonce)
			if e != nil {
				return identity.ErrUnavailable
			}
			generation = semanticHex(version, 32)
			if _, e = tx.ExecContext(ctx, "INSERT INTO semantic_generations VALUES(?,?,?,?,?,?,'staging',UTC_TIMESTAMP(3))", generation, class, profile, snapshot.Epoch, semanticHex(snapshot.Digest, 32), len(snapshot.Sources)); e != nil {
				return documentError(ctx, e)
			}
		} else {
			var digest []byte
			var sourceEpoch uint64
			var count int
			var generationState string
			if e = tx.QueryRowContext(ctx, "SELECT source_epoch,source_digest,source_count,state FROM semantic_generations WHERE generation_id=? AND class_id=? AND profile_id=? FOR UPDATE", generation, class, profile).Scan(&sourceEpoch, &digest, &count, &generationState); e != nil {
				return documentError(ctx, e)
			}
			if generationState != "staging" || sourceEpoch != snapshot.Epoch || hex.EncodeToString(digest) != snapshot.Digest || count != len(snapshot.Sources) {
				return failBuildTX(ctx, tx, id, version, "index_changed")
			}
		}
		if epoch == ^uint64(0) {
			return failBuildTX(ctx, tx, id, version, "internal_failure")
		}
		epoch++
		if _, e = tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET state='running',generation_id=?,source_count=?,execution_epoch=?,worker_owner=?,lease_until=UTC_TIMESTAMP(3)+INTERVAL 60 SECOND,updated_at=UTC_TIMESTAMP(3) WHERE id=?", generation, len(snapshot.Sources), epoch, semanticHex(owner, 16), id); e != nil {
			return documentError(ctx, e)
		}
		// A planned attempt has never received a dispatch grant. Rebinding it
		// under the new lease preserves its ID and prevents an old owner send.
		if _, e = tx.ExecContext(ctx, "UPDATE semantic_embedding_attempts SET execution_epoch=? WHERE job_id=? AND state='planned'", epoch, id); e != nil {
			return documentError(ctx, e)
		}
		if e = s.semanticHook("build-claim"); e != nil {
			return e
		}
		out = semantic.BuildWork{JobID: id, ClassID: class, Version: version, Owner: owner, Epoch: epoch, Snapshot: snapshot}
  if s.PersonalModels {
   var teacher string
   if e=tx.QueryRowContext(ctx,"SELECT created_by FROM semantic_index_jobs WHERE id=?",id).Scan(&teacher);e!=nil{return e}
   out.ModelOwner=teacher
   out.ModelVersions,e=assistant.LoadPersonalJob(ctx,tx,"embedding",id,teacher,[]string{"embedding"});if e!=nil{return e}
  }
  claimed = true
		return nil
	})
	if err != nil {
		return semantic.BuildWork{}, err
	}
	if !claimed {
		return semantic.BuildWork{}, semantic.ErrNoBuild
	}
	return out, nil
}

func buildAuthority(ctx context.Context, tx *sql.Tx, w semantic.BuildWork) (semantic.Snapshot, error) {
	var state string
	var epoch uint64
	var owner, generation, profile []byte
	var lease sql.NullTime
	var now time.Time
	var total sql.NullInt64
	var processed int
	err := tx.QueryRowContext(ctx, "SELECT state,execution_epoch,worker_owner,generation_id,profile_id,lease_until,UTC_TIMESTAMP(3),source_count,processed FROM semantic_index_jobs WHERE id=? AND class_id=? FOR UPDATE", w.JobID, w.ClassID).Scan(&state, &epoch, &owner, &generation, &profile, &lease, &now, &total, &processed)
	if errors.Is(err, sql.ErrNoRows) {
		return semantic.Snapshot{}, semantic.ErrBuildLost
	}
	if err != nil {
		return semantic.Snapshot{}, documentError(ctx, err)
	}
	if state != "running" || epoch != w.Epoch || !bytes.Equal(owner, semanticHex(w.Owner, 16)) || len(owner) != 16 || hex.EncodeToString(generation) != w.Version || hex.EncodeToString(profile) != semantic.ProfileID || !lease.Valid || !lease.Time.After(now) {
		return semantic.Snapshot{}, semantic.ErrBuildLost
	}
	var sourceEpoch uint64
	var digest []byte
	var count int
	var generationState string
	var identityJSON []byte
	var dimensions int
	if err = tx.QueryRowContext(ctx, `SELECT g.source_epoch,g.source_digest,g.source_count,g.state,p.identity_json,p.dimensions FROM semantic_generations g JOIN semantic_profiles p ON p.profile_id=g.profile_id WHERE g.generation_id=? AND g.class_id=? AND g.profile_id=? FOR UPDATE`, generation, w.ClassID, profile).Scan(&sourceEpoch, &digest, &count, &generationState, &identityJSON, &dimensions); err != nil {
		return semantic.Snapshot{}, documentError(ctx, err)
	}
	if generationState != "staging" || sourceEpoch != w.Snapshot.Epoch || hex.EncodeToString(digest) != w.Snapshot.Digest || count != len(w.Snapshot.Sources) || !total.Valid || total.Int64 != int64(count) || processed > count || dimensions != semantic.Dimensions || !semantic.ValidProfileIdentity(identityJSON) || w.Snapshot.ClassID != w.ClassID {
		return semantic.Snapshot{}, indexLag()
	}
	return w.Snapshot, nil
}

func freshBuildSources(ctx context.Context, tx *sql.Tx, w semantic.BuildWork) (semantic.Snapshot, error) {
	if _, err := buildAuthority(ctx, tx, w); err != nil {
		return semantic.Snapshot{}, err
	}
	snapshot, err := semanticSources(ctx, tx, identity.Principal{ClassID: w.ClassID, Role: "teacher"})
	if err != nil {
		return semantic.Snapshot{}, err
	}
	if snapshot.Epoch != w.Snapshot.Epoch || snapshot.Digest != w.Snapshot.Digest {
		return semantic.Snapshot{}, indexLag()
	}
	return snapshot, nil
}

func (s *Store) HeartbeatSemanticBuild(ctx context.Context, w semantic.BuildWork) error {
	return s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		if _, err := buildAuthority(ctx, tx, w); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET lease_until=UTC_TIMESTAMP(3)+INTERVAL 60 SECOND,updated_at=UTC_TIMESTAMP(3) WHERE id=?", w.JobID)
		return documentError(ctx, err)
	})
}

func buildSource(snapshot semantic.Snapshot, key string) (semantic.Source, error) {
	for _, source := range snapshot.Sources {
		if source.Key == key {
			return source, nil
		}
	}
	return semantic.Source{}, semantic.ErrInvalidSource
}

func reusableSemanticArtifact(ctx context.Context, tx *sql.Tx, class string, source semantic.Source) (bool, error) {
	var raw, digest, quote []byte
	var document, kind string
	var chunk sql.NullString
	var version, revision, ordinal sql.NullInt64
	var state sql.NullString
	err := tx.QueryRowContext(ctx, `SELECT a.quote_digest,a.document_id,a.source_kind,a.parsed_chunk_id,a.parsed_version,a.ocr_revision,a.ocr_ordinal,a.vector_bytes,a.vector_digest,t.state
 FROM semantic_vector_artifacts a LEFT JOIN semantic_embedding_attempts t ON t.attempt_id=a.attempt_id AND t.class_id=a.class_id AND t.profile_id=a.profile_id AND t.source_key=a.source_key AND t.input_digest=a.input_digest
 WHERE a.class_id=? AND a.profile_id=? AND a.source_key=? AND a.input_digest=?`, class, semanticHex(semantic.ProfileID, 32), semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32)).Scan(&quote, &document, &kind, &chunk, &version, &revision, &ordinal, &raw, &digest, &state)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, documentError(ctx, err)
	}
	if !state.Valid || state.String != "settled" || hex.EncodeToString(quote) != source.QuoteDigest || len(digest) != 32 {
		return false, semantic.ErrInvalidSource
	}
	if c := source.Citation.Parsed; c != nil {
		if document != c.ID || kind != "parsed" || !chunk.Valid || chunk.String != c.ChunkID || !version.Valid || version.Int64 != int64(c.Version) || revision.Valid || ordinal.Valid {
			return false, semantic.ErrInvalidSource
		}
	} else {
		c := source.Citation.OCR
		if document != c.DocumentID || kind != "ocr" || chunk.Valid || version.Valid || !revision.Valid || revision.Int64 != int64(c.Revision) || !ordinal.Valid || ordinal.Int64 != int64(source.Ordinal) {
			return false, semantic.ErrInvalidSource
		}
	}
	var expected [32]byte
	copy(expected[:], digest)
	if _, err = semantic.DecodeVector(raw, expected); err != nil {
		return false, semantic.ErrInvalidVector
	}
	return true, nil
}

func attachSemanticItem(ctx context.Context, tx *sql.Tx, w semantic.BuildWork, source semantic.Source) error {
	if _, err := tx.ExecContext(ctx, `INSERT INTO semantic_generation_items VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE source_key=source_key`, semanticHex(w.Version, 32), w.ClassID, semanticHex(semantic.ProfileID, 32), semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32)); err != nil {
		return documentError(ctx, err)
	}
	_, err := tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET processed=(SELECT COUNT(*) FROM semantic_generation_items WHERE generation_id=?),updated_at=UTC_TIMESTAMP(3) WHERE id=?", semanticHex(w.Version, 32), w.JobID)
	return documentError(ctx, err)
}

func (s *Store) PlanSemanticSource(ctx context.Context, w semantic.BuildWork, key string) (semantic.SourcePlan, error) {
	var out semantic.SourcePlan
	err := s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, err := freshBuildSources(ctx, tx, w)
		if err != nil {
			return err
		}
		source, err := buildSource(snapshot, key)
		if err != nil {
			return err
		}
		reuse, err := reusableSemanticArtifact(ctx, tx, w.ClassID, source)
		if err != nil {
			return err
		}
		if reuse {
			if err = attachSemanticItem(ctx, tx, w, source); err != nil {
				return err
			}
			out = semantic.SourcePlan{Source: source, Reused: true}
			return nil
		}
		var attempt []byte
		var state string
		var epoch uint64
		err = tx.QueryRowContext(ctx, "SELECT attempt_id,state,execution_epoch FROM semantic_embedding_attempts WHERE job_id=? AND source_key=? AND input_digest=? ORDER BY attempt_id LIMIT 1 FOR UPDATE", w.JobID, semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32)).Scan(&attempt, &state, &epoch)
		if err == nil {
			if state != "planned" || epoch != w.Epoch {
				return semantic.ErrBuildInterrupted
			}
			out = semantic.SourcePlan{Source: source, AttemptID: hex.EncodeToString(attempt)}
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return documentError(ctx, err)
		}
		id, err := semanticNonce()
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO semantic_embedding_attempts VALUES(?,?,?,?,?,?,?,'planned')", semanticHex(id, 16), w.JobID, w.ClassID, semanticHex(semantic.ProfileID, 32), w.Epoch, semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32)); err != nil {
			return documentError(ctx, err)
		}
		if err = s.semanticHook("build-plan"); err != nil {
			return err
		}
		out = semantic.SourcePlan{Source: source, AttemptID: id}
		return nil
	})
	if err != nil {
		return semantic.SourcePlan{}, err
	}
	return out, nil
}

func (s *Store) DispatchSemanticSource(ctx context.Context, w semantic.BuildWork, plan semantic.SourcePlan) error {
	return s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, err := freshBuildSources(ctx, tx, w)
		if err != nil {
			return err
		}
		source, err := buildSource(snapshot, plan.Source.Key)
		if err != nil || source.InputDigest != plan.Source.InputDigest || len(semanticHex(plan.AttemptID, 16)) != 16 {
			return semantic.ErrInvalidSource
		}
		r, err := tx.ExecContext(ctx, "UPDATE semantic_embedding_attempts SET state='dispatched' WHERE attempt_id=? AND job_id=? AND class_id=? AND profile_id=? AND execution_epoch=? AND source_key=? AND input_digest=? AND state='planned'", semanticHex(plan.AttemptID, 16), w.JobID, w.ClassID, semanticHex(semantic.ProfileID, 32), w.Epoch, semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32))
		if err != nil {
			return documentError(ctx, err)
		}
		n, err := r.RowsAffected()
		if err != nil || n != 1 {
			return semantic.ErrBuildLost
		}
		return s.semanticHook("build-dispatch")
	})
}

func (s *Store) SaveSemanticSource(ctx context.Context, w semantic.BuildWork, plan semantic.SourcePlan, batch semantic.EmbeddingBatch) error {
	if batch.AttemptID != plan.AttemptID || len(batch.Artifacts) != 1 {
		return semantic.ErrInvalidSource
	}
	artifact := batch.Artifacts[0]
	if _, err := semantic.DecodeVector(artifact.Bytes, artifact.Digest); err != nil {
		return err
	}
	return s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, err := freshBuildSources(ctx, tx, w)
		if err != nil {
			return err
		}
		source, err := buildSource(snapshot, plan.Source.Key)
		if err != nil || source.InputDigest != plan.Source.InputDigest {
			return semantic.ErrInvalidSource
		}
		var state string
		var epoch uint64
		if err = tx.QueryRowContext(ctx, "SELECT state,execution_epoch FROM semantic_embedding_attempts WHERE attempt_id=? AND job_id=? AND class_id=? AND profile_id=? AND source_key=? AND input_digest=? FOR UPDATE", semanticHex(plan.AttemptID, 16), w.JobID, w.ClassID, semanticHex(semantic.ProfileID, 32), semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32)).Scan(&state, &epoch); err != nil {
			return documentError(ctx, err)
		}
		if state != "dispatched" || epoch != w.Epoch {
			return semantic.ErrBuildLost
		}
		kind := "ocr"
		var document string
		var chunk, version, revision, ordinal any
		if c := source.Citation.Parsed; c != nil {
			kind = "parsed"
			document = c.ID
			chunk = c.ChunkID
			version = c.Version
		} else {
			c := source.Citation.OCR
			document = c.DocumentID
			revision = c.Revision
			ordinal = source.Ordinal
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO semantic_vector_artifacts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", w.ClassID, semanticHex(semantic.ProfileID, 32), semanticHex(source.Key, 32), semanticHex(source.InputDigest, 32), semanticHex(source.QuoteDigest, 32), document, kind, chunk, version, revision, ordinal, semanticHex(plan.AttemptID, 16), artifact.Bytes, artifact.Digest[:]); err != nil {
			return documentError(ctx, err)
		}
		if _, err = tx.ExecContext(ctx, "UPDATE semantic_embedding_attempts SET state='settled' WHERE attempt_id=?", semanticHex(plan.AttemptID, 16)); err != nil {
			return documentError(ctx, err)
		}
		if err = attachSemanticItem(ctx, tx, w, source); err != nil {
			return err
		}
		return s.semanticHook("build-artifact")
	})
}

func (s *Store) CompleteSemanticBuild(ctx context.Context, w semantic.BuildWork) error {
	return s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, err := freshBuildSources(ctx, tx, w)
		if err != nil {
			return err
		}
		if _, err = semanticCandidates(ctx, tx, snapshot, w.Version); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE semantic_generations SET state='complete' WHERE generation_id=?", semanticHex(w.Version, 32)); err != nil {
			return documentError(ctx, err)
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO semantic_index_heads VALUES(?,?,?) ON DUPLICATE KEY UPDATE generation_id=?,profile_id=?`, w.ClassID, semanticHex(w.Version, 32), semanticHex(semantic.ProfileID, 32), semanticHex(w.Version, 32), semanticHex(semantic.ProfileID, 32)); err != nil {
			return documentError(ctx, err)
		}
		if err = s.semanticHook("build-head"); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "UPDATE semantic_index_jobs SET state='succeeded',processed=source_count,worker_owner=NULL,lease_until=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=?", w.JobID)
		return documentError(ctx, err)
	})
}

func (s *Store) FailSemanticBuild(ctx context.Context, w semantic.BuildWork, reason string) error {
	return s.semanticBuildTX(ctx, w.ClassID, func(ctx context.Context, tx *sql.Tx) error {
		if _, err := buildAuthority(ctx, tx, w); err != nil {
			return err
		}
		return failBuildTX(ctx, tx, w.JobID, w.Version, reason)
	})
}
