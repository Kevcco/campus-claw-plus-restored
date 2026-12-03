package mysqlstore

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func indexLag() error { return errors.Join(identity.ErrUnavailable, semantic.ErrIndexLag) }

func (s *Store) AdmitSemanticQuery(ctx context.Context, p identity.Principal) error {
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return identity.ErrUnavailable
	}
	// assignmentTx write=true locks users before sessions. Every session and
	// class for a user therefore shares this one persistent rolling window.
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var now time.Time
		if err := tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(3)").Scan(&now); err != nil {
			return documentError(ctx, err)
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM semantic_query_quota WHERE user_id=? AND admitted_at<=?", p.UserID, now.Add(-60*time.Second)); err != nil {
			return documentError(ctx, err)
		}
		var count int
		var oldest sql.NullTime
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*),MIN(admitted_at) FROM semantic_query_quota WHERE user_id=?", p.UserID).Scan(&count, &oldest); err != nil {
			return documentError(ctx, err)
		}
		if count >= 30 {
			if !oldest.Valid {
				return identity.ErrUnavailable
			}
			wait := oldest.Time.Add(60 * time.Second).Sub(now)
			return &semantic.RateError{Seconds: max(1, int((wait+time.Second-1)/time.Second))}
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO semantic_query_quota(user_id,admitted_at,request_nonce) VALUES(?,?,?)", p.UserID, now, nonce[:])
		return documentError(ctx, err)
	})
}

func semanticHead(ctx context.Context, tx *sql.Tx, snapshot semantic.Snapshot) (string, error) {
	var id, profile, digest, identityJSON []byte
	var epoch uint64
	var count, dimensions int
	var state string
	err := tx.QueryRowContext(ctx, `SELECT h.generation_id,h.profile_id,g.source_epoch,g.source_digest,g.source_count,g.state,p.dimensions,p.identity_json
 FROM semantic_index_heads h JOIN semantic_generations g ON g.generation_id=h.generation_id AND g.class_id=h.class_id AND g.profile_id=h.profile_id
 JOIN semantic_profiles p ON p.profile_id=h.profile_id WHERE h.class_id=?`, snapshot.ClassID).Scan(&id, &profile, &epoch, &digest, &count, &state, &dimensions, &identityJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return "", indexLag()
	}
	if err != nil {
		return "", documentError(ctx, err)
	}
	if len(id) != 32 || hex.EncodeToString(profile) != semantic.ProfileID || epoch != snapshot.Epoch || hex.EncodeToString(digest) != snapshot.Digest || count != len(snapshot.Sources) || state != "complete" || dimensions != semantic.Dimensions || !semantic.ValidProfileIdentity(identityJSON) {
		return "", indexLag()
	}
	return hex.EncodeToString(id), nil
}

func (s *Store) LoadSemanticIndex(ctx context.Context, p identity.Principal) (semantic.Index, error) {
	var out semantic.Index
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, e := semanticSources(ctx, tx, p)
		if e != nil {
			return e
		}
		version, e := semanticHead(ctx, tx, snapshot)
		if e != nil {
			return e
		}
		candidates, e := semanticCandidates(ctx, tx, snapshot, version)
		if e != nil {
			return e
		}
		out = semantic.Index{Snapshot: snapshot, Version: version, Candidates: candidates}
		return nil
	})
	if err != nil {
		return semantic.Index{}, err
	}
	return out, nil
}

func (s *Store) VerifySemanticIndex(ctx context.Context, p identity.Principal, expected semantic.Index, keys []string) ([]semantic.Citation, error) {
	out := []semantic.Citation{}
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		snapshot, e := semanticSources(ctx, tx, p)
		if e != nil {
			return e
		}
		version, e := semanticHead(ctx, tx, snapshot)
		if e != nil {
			return e
		}
		if expected.Snapshot.ClassID != p.ClassID || expected.Snapshot.Digest != snapshot.Digest || expected.Snapshot.Epoch != snapshot.Epoch || expected.Version != version {
			return indexLag()
		}
		citations := make(map[string]semantic.Citation, len(snapshot.Sources))
		for _, source := range snapshot.Sources {
			citations[source.Key] = source.Citation
		}
		seen := make(map[string]bool, len(keys))
		for _, key := range keys {
			c, ok := citations[key]
			if !ok || seen[key] {
				return identity.ErrUnavailable
			}
			seen[key] = true
			out = append(out, c)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// semanticCandidates validates an entire generation inside the caller's
// source/authority transaction, without requiring it to be the current head.
func semanticCandidates(ctx context.Context, tx *sql.Tx, snapshot semantic.Snapshot, version string) ([]semantic.Candidate, error) {
	generation, _ := hex.DecodeString(version)
	profile, _ := hex.DecodeString(semantic.ProfileID)
	rows, e := tx.QueryContext(ctx, `SELECT a.source_key,a.input_digest,a.quote_digest,a.document_id,a.source_kind,a.parsed_chunk_id,a.parsed_version,a.ocr_revision,a.ocr_ordinal,a.vector_bytes,a.vector_digest,t.state
 FROM semantic_generation_items i JOIN semantic_vector_artifacts a ON a.class_id=i.class_id AND a.profile_id=i.profile_id AND a.source_key=i.source_key AND a.input_digest=i.input_digest
 JOIN semantic_embedding_attempts t ON t.attempt_id=a.attempt_id AND t.class_id=a.class_id AND t.profile_id=a.profile_id AND t.source_key=a.source_key AND t.input_digest=a.input_digest
 WHERE i.class_id=? AND i.profile_id=? AND i.generation_id=?`, snapshot.ClassID, profile, generation)
	if e != nil {
		return nil, documentError(ctx, e)
	}
	defer rows.Close()
	sources := make(map[string]semantic.Source, len(snapshot.Sources))
	for _, source := range snapshot.Sources {
		sources[source.Key] = source
	}
	vectors := make(map[string]semantic.Vector, len(snapshot.Sources))
	for rows.Next() {
		var key, input, quote, raw, digest []byte
		var document, kind, attemptState string
		var chunk sql.NullString
		var parsed, revision, ordinal sql.NullInt64
		if e = rows.Scan(&key, &input, &quote, &document, &kind, &chunk, &parsed, &revision, &ordinal, &raw, &digest, &attemptState); e != nil {
			return nil, documentError(ctx, e)
		}
		keyHex := hex.EncodeToString(key)
		source, ok := sources[keyHex]
		if !ok || vectors[keyHex] != nil || hex.EncodeToString(input) != source.InputDigest || hex.EncodeToString(quote) != source.QuoteDigest || attemptState != "settled" || len(digest) != 32 {
			return nil, identity.ErrUnavailable
		}
		if c := source.Citation.Parsed; c != nil {
			if kind != "parsed" || document != c.ID || !chunk.Valid || chunk.String != c.ChunkID || !parsed.Valid || parsed.Int64 != int64(c.Version) || revision.Valid || ordinal.Valid {
				return nil, identity.ErrUnavailable
			}
		} else {
			c := source.Citation.OCR
			if kind != "ocr" || document != c.DocumentID || chunk.Valid || parsed.Valid || !revision.Valid || revision.Int64 != int64(c.Revision) || !ordinal.Valid || ordinal.Int64 != int64(source.Ordinal) {
				return nil, identity.ErrUnavailable
			}
		}
		var expected [32]byte
		copy(expected[:], digest)
		vector, e := semantic.DecodeVector(raw, expected)
		if e != nil {
			return nil, identity.ErrUnavailable
		}
		vectors[keyHex] = vector
	}
	if e = rows.Err(); e != nil {
		return nil, documentError(ctx, e)
	}
	if len(vectors) != len(snapshot.Sources) {
		return nil, identity.ErrUnavailable
	}
	candidates := make([]semantic.Candidate, 0, len(snapshot.Sources))
	for _, source := range snapshot.Sources {
		_, quote := source.Text()
		candidates = append(candidates, semantic.Candidate{Key: source.Key, Quote: quote, Vector: vectors[source.Key]})
	}
	return candidates, nil
}
