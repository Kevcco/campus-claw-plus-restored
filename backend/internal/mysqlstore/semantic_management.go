package mysqlstore

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
 "github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/sourceepoch"
)

func (s *Store) semanticHook(stage string) error {
	if s.SemanticHook != nil {
		return s.SemanticHook(stage)
	}
	return nil
}

// RebuildSemanticIndex creates only durable intent, never an embedding call.
// The HTTP consumer must use the existing shared material write limiter.
func (s *Store) RebuildSemanticIndex(ctx context.Context, p identity.Principal, key string, input semantic.RebuildInput) ([]byte, error) {
	if err := materials.Writable(p); err != nil {
		return nil, err
	}
	if !materials.ValidKey(key) || !semantic.ValidRebuild(input) {
		return nil, identity.ErrInvalid
	}
	digest, _ := hex.DecodeString(semantic.RebuildDigest(input))
	profile, _ := hex.DecodeString(semantic.ProfileID)
	var out []byte
	err := s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var oldDigest, oldProfile, raw []byte
		var job string
		// A locking read must not establish a stale RR snapshot before taking
		// the class epoch lock. Replays authorize first, then ignore new state.
		err := tx.QueryRowContext(ctx, `SELECT payload_digest,profile_id,job_id,response_body FROM semantic_rebuild_keys WHERE user_id=? AND class_id=? AND idempotency_key=? FOR UPDATE`, p.UserID, p.ClassID, key).Scan(&oldDigest, &oldProfile, &job, &raw)
		if err == nil {
			if !bytes.Equal(digest, oldDigest) || !bytes.Equal(profile, oldProfile) {
				return semantic.ErrIdempotencyConflict
			}
			if !semantic.ValidAccepted(raw, job) {
				return identity.ErrUnavailable
			}
			out = append([]byte{}, raw...)
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return documentError(ctx, err)
		}
		class, err := strconv.ParseUint(p.ClassID, 10, 63)
		if err != nil || class == 0 {
			return identity.ErrUnauthenticated
		}
		if err = sourceepoch.Lock(ctx, tx, class); err != nil {
			return documentError(ctx, err)
		}
		if input.RetryJobID != nil {
			var state string
			err = tx.QueryRowContext(ctx, "SELECT state FROM semantic_index_jobs WHERE id=? AND class_id=? AND profile_id=? FOR UPDATE", *input.RetryJobID, p.ClassID, profile).Scan(&state)
			if errors.Is(err, sql.ErrNoRows) {
				return identity.ErrNotFound
			}
			if err != nil {
				return documentError(ctx, err)
			}
			if state != "failed" {
				return identity.ErrConflict
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO semantic_profiles(profile_id,identity_json,dimensions) VALUES(?,?,4096) ON DUPLICATE KEY UPDATE profile_id=profile_id`, profile, semantic.ProfileIdentity()); err != nil {
			return documentError(ctx, err)
		}
		var dimensions int
		var storedIdentity []byte
		if err = tx.QueryRowContext(ctx, "SELECT dimensions,identity_json FROM semantic_profiles WHERE profile_id=?", profile).Scan(&dimensions, &storedIdentity); err != nil {
			return documentError(ctx, err)
		}
		if dimensions != 4096 || !semantic.ValidProfileIdentity(storedIdentity) {
			return identity.ErrUnavailable
		}
		var activeProfile []byte
		err = tx.QueryRowContext(ctx, "SELECT id,profile_id FROM semantic_index_jobs WHERE active_class=? FOR UPDATE", p.ClassID).Scan(&job, &activeProfile)
		if err == nil {
			if !bytes.Equal(activeProfile, profile) {
				return identity.ErrUnavailable
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return documentError(ctx, err)
		} else {
			job = ""
			if !input.Force && input.RetryJobID == nil {
				snapshot, e := semanticSources(ctx, tx, p)
				if e != nil {
					return e
				}
				version, e := semanticHead(ctx, tx, snapshot)
				if e == nil {
					if _, e = semanticCandidates(ctx, tx, snapshot, version); e != nil {
						return e
					}
					generation, _ := hex.DecodeString(version)
					e = tx.QueryRowContext(ctx, "SELECT id FROM semantic_index_jobs WHERE class_id=? AND profile_id=? AND generation_id=? AND state='succeeded' ORDER BY id DESC LIMIT 1 FOR UPDATE", p.ClassID, profile, generation).Scan(&job)
					if e != nil {
						return identity.ErrUnavailable
					}
				} else if !errors.Is(e, semantic.ErrIndexLag) {
					return e
				}
			}
			if job == "" {
				result, e := tx.ExecContext(ctx, `INSERT INTO semantic_index_jobs(class_id,created_by,profile_id,state,retry_of,created_at,updated_at) VALUES(?,?,?,'queued',?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`, p.ClassID, p.UserID, profile, input.RetryJobID)
				if e != nil {
					return documentError(ctx, e)
				}
				id, e := result.LastInsertId()
				if e != nil || id < 1 {
					return identity.ErrUnavailable
				}
				job = strconv.FormatInt(id, 10)
 if s.PersonalModels {if e=assistant.BindPersonalJob(ctx,tx,"embedding",job,p.UserID,[]string{"embedding"});e!=nil{return e}}
				if e = s.semanticHook("rebuild-job"); e != nil {
					return e
				}
			}
		}
		body, e := semantic.AcceptedBytes(job)
		if e != nil {
			return identity.ErrUnavailable
		}
		if _, e = tx.ExecContext(ctx, `INSERT INTO semantic_rebuild_keys VALUES(?,?,?,?,?,?,?)`, p.UserID, p.ClassID, key, digest, profile, job, body); e != nil {
			return documentError(ctx, e)
		}
		if e = s.semanticHook("rebuild-receipt"); e != nil {
			return e
		}
		out = body
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func scanSemanticJob(row interface{ Scan(...any) error }) (*semantic.Job, error) {
	var j semantic.Job
	var total sql.NullInt64
	var reason sql.NullString
	if err := row.Scan(&j.ID, &j.State, &j.Processed, &total, &reason); err != nil {
		return nil, err
	}
	if total.Valid {
		n := int(total.Int64)
		j.Total = &n
	}
	if reason.Valid {
		j.Failure = &reason.String
	}
	j.CanRetry = j.State == "failed"
	if !semantic.ValidJob(j) {
		return nil, identity.ErrUnavailable
	}
	return &j, nil
}

func (s *Store) GetSemanticIndexStatus(ctx context.Context, p identity.Principal, jobID string) (semantic.IndexStatus, error) {
	if err := materials.Writable(p); err != nil {
		return semantic.IndexStatus{}, err
	}
	if jobID != "" && !materials.ValidID(jobID) {
		return semantic.IndexStatus{}, identity.ErrInvalid
	}
	out := semantic.IndexStatus{State: "empty", ProfileID: semantic.ProfileID}
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		// Resolve an explicitly addressed job before inspecting this class's
		// index dependencies: cross-class and missing resources remain404.
		profile, _ := hex.DecodeString(semantic.ProfileID)
		query := "SELECT id,state,processed,source_count,failure_reason FROM semantic_index_jobs WHERE class_id=? AND profile_id=?"
		args := []any{p.ClassID, profile}
		if jobID != "" {
			query += " AND id=?"
			args = append(args, jobID)
		} else {
			query += " ORDER BY id DESC LIMIT 1"
		}
		var e error
		out.Job, e = scanSemanticJob(tx.QueryRowContext(ctx, query, args...))
		if errors.Is(e, sql.ErrNoRows) {
			if jobID != "" {
				return identity.ErrNotFound
			}
			out.Job = nil
		} else if e != nil {
			return documentError(ctx, e)
		}
		snapshot, e := semanticSources(ctx, tx, p)
		if e != nil {
			return e
		}
		var raw []byte
		e = tx.QueryRowContext(ctx, "SELECT generation_id FROM semantic_index_heads WHERE class_id=?", p.ClassID).Scan(&raw)
		if e == nil {
			if len(raw) != 32 {
				return identity.ErrUnavailable
			}
			version := hex.EncodeToString(raw)
			out.Version = &version
			out.State = "lagging"
			if current, e := semanticHead(ctx, tx, snapshot); e == nil {
				if _, e = semanticCandidates(ctx, tx, snapshot, current); e != nil {
					return e
				}
				out.State = "ready"
			} else if !errors.Is(e, semantic.ErrIndexLag) {
				return e
			}
		} else if !errors.Is(e, sql.ErrNoRows) {
			return documentError(ctx, e)
		}
		return nil
	})
	if err != nil {
		return semantic.IndexStatus{}, err
	}
	return out, nil
}
