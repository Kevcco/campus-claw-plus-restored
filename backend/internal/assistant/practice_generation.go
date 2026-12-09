package assistant

import (
	"context"
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed 015_practice_generations.sql
var practiceGenerationsMigration string

var (
	ErrPracticeSource     = errors.New("所选讲义已更新、不可读或缺少可用正文，请重新选择讲义或改为手写")
	ErrPracticeUnknown    = errors.New("上次生成请求的结果尚未确认，请返回草稿手工编辑")
	ErrPracticeSuggestion = errors.New("未能从所选讲义生成有效题目，可更换讲义或手写")
)

type PracticeSuggestion struct {
	Questions       []PracticeQuestion `json:"questions"`
	MaterialID      string             `json:"material_id"`
	MaterialVersion int                `json:"material_version"`
	Excerpt         string             `json:"excerpt"`
	Offset          int                `json:"offset"`
}

type PracticeGeneration struct {
	Attempt    string
	Topic      string
	Suggestion PracticeSuggestion
}

// Validate the draft owner, version and current material before both dispatch and response.
func practiceGenerationSource(ctx context.Context, tx *sql.Tx, p identity.Principal, id string, version uint64) (PracticeGeneration, error) {
	var out PracticeGeneration
	draft, err := getPracticeDraft(ctx, tx, p, id, true)
	if err != nil {
		return out, err
	}
	if draft.Version != version || draft.AssignmentID != "" {
		return out, identity.ErrConflict
	}
	if draft.MaterialID == "" {
		return out, ErrPracticeSource
	}
	var body string
	err = tx.QueryRowContext(ctx, "SELECT body FROM materials WHERE class_id=? AND id=? AND version=? AND index_status='ready' FOR SHARE", p.ClassID, draft.MaterialID, draft.MaterialVersion).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrPracticeSource
	}
	if err != nil {
		return out, err
	}
	excerpt, offset := Passage(body, draft.Topic)
	if strings.TrimSpace(excerpt) == "" {
		return out, ErrPracticeSource
	}
	out.Topic = draft.Topic
	out.Suggestion = PracticeSuggestion{MaterialID: draft.MaterialID, MaterialVersion: draft.MaterialVersion, Excerpt: excerpt, Offset: offset}
	return out, nil
}

// A committed unknown row precedes the provider call. Lost responses cannot silently cause a second bill.
func (s Store) BeginPracticeGeneration(ctx context.Context, p identity.Principal, id, request string, version uint64) (PracticeGeneration, bool, error) {
	var out PracticeGeneration
	key, err := hex.DecodeString(request)
	if err != nil || len(key) != 16 || hex.EncodeToString(key) != request || version == 0 {
		return out, false, identity.ErrInvalid
	}
	tx, err := practiceTx(ctx, s.DB, p, true, true)
	if err != nil {
		return out, false, err
	}
	defer tx.Rollback()
	out, err = practiceGenerationSource(ctx, tx, p, id, version)
	if err != nil {
		return out, false, err
	}
	var state string
	var savedVersion uint64
	var saved []byte
	err = tx.QueryRowContext(ctx, "SELECT expected_version,state,suggestion FROM practice_generation_attempts WHERE draft_id=? AND request_id=?", id, request).Scan(&savedVersion, &state, &saved)
	switch {
	case err == nil:
		if savedVersion != version {
			return out, false, identity.ErrConflict
		}
		switch state {
		case "ready":
			if json.Unmarshal(saved, &out.Suggestion) != nil {
				return out, false, identity.ErrUnavailable
			}
			return out, false, tx.Commit()
		case "failed":
			return out, false, ErrPracticeSuggestion
		default:
			return out, false, ErrPracticeUnknown
		}
	case !errors.Is(err, sql.ErrNoRows):
		return out, false, err
	}
	var pending int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_generation_attempts WHERE draft_id=? AND expected_version=? AND state='unknown'", id, version).Scan(&pending); err != nil {
		return out, false, err
	}
	if pending != 0 {
		return out, false, ErrPracticeUnknown
	}
	var random [16]byte
	if _, err = rand.Read(random[:]); err != nil {
		return out, false, err
	}
	out.Attempt = hex.EncodeToString(random[:])
	if _, err = tx.ExecContext(ctx, "INSERT INTO practice_generation_attempts(draft_id,expected_version,request_id,attempt_id,state) VALUES(?,?,?,?,'unknown')", id, version, request, out.Attempt); err != nil {
		return out, false, err
	}
	return out, true, tx.Commit()
}

func (s Store) FinishPracticeGeneration(ctx context.Context, p identity.Principal, id string, version uint64, attempt string, questions []PracticeQuestion) (PracticeSuggestion, error) {
	var empty PracticeSuggestion
	tx, err := practiceTx(ctx, s.DB, p, true, true)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback()
	source, err := practiceGenerationSource(ctx, tx, p, id, version)
	if err != nil {
		return empty, err
	}
	total := 0
	if len(questions) < 1 || len(questions) > 2 {
		return empty, ErrPracticeSuggestion
	}
	for _, q := range questions {
		if !practiceQuestionReady(q) {
			return empty, ErrPracticeSuggestion
		}
		total += q.MaxScore
	}
	if total > 100000 {
		return empty, ErrPracticeSuggestion
	}
	source.Suggestion.Questions = questions
	raw, err := json.Marshal(source.Suggestion)
	if err != nil {
		return empty, err
	}
	res, err := tx.ExecContext(ctx, "UPDATE practice_generation_attempts SET state='ready',suggestion=? WHERE draft_id=? AND expected_version=? AND attempt_id=? AND state='unknown'", raw, id, version, attempt)
	if err != nil {
		return empty, err
	}
	count, err := res.RowsAffected()
	if err != nil {
		return empty, err
	}
	if count != 1 {
		return empty, identity.ErrConflict
	}
	return source.Suggestion, tx.Commit()
}

func (s Store) FailPracticeSuggestion(ctx context.Context, id, attempt string) error {
	_, err := s.DB.ExecContext(ctx, "UPDATE practice_generation_attempts SET state='failed' WHERE draft_id=? AND attempt_id=? AND state='unknown'", id, attempt)
	return err
}
