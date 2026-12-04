package assistant

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"regexp"
	"unicode/utf8"
)

type SkillTrialInput struct {
	ID       string `json:"request_id"`
	SkillID  string `json:"skill_id"`
	Version  int    `json:"version"`
	Question string `json:"question"`
}
type SkillTrial struct {
	State   string `json:"state"`
	Answer  string `json:"answer"`
	SkillID string `json:"skill_id"`
	Version int    `json:"version"`
}

var trialID = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func (v SkillTrialInput) Valid() bool {
	return trialID.MatchString(v.ID) && skillID.MatchString(v.SkillID) && v.Version > 0 && utf8.RuneCountInString(v.Question) > 0 && utf8.RuneCountInString(v.Question) <= 2000
}
func (s Store) BeginSkillTrial(ctx context.Context, p identity.Principal, v SkillTrialInput) (SkillTrial, bool, error) {
	out := SkillTrial{SkillID: v.SkillID, Version: v.Version}
	raw, _ := json.Marshal(v)
	sum := sha256.Sum256(raw)
	digest := hex.EncodeToString(sum[:])
	result, err := s.DB.ExecContext(ctx, `INSERT IGNORE INTO assistant_skill_trials(user_id,class_id,request_id,digest,state,answer) SELECT ?,?,?,?,'running','' WHERE `+active, append([]any{p.UserID, p.ClassID, v.ID, digest}, scope(p)[2:]...)...)
	if err != nil {
		return out, false, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return out, false, err
	}
	var got string
	err = s.DB.QueryRowContext(ctx, `SELECT digest,IF(state='running' AND created_at<UTC_TIMESTAMP(3)-INTERVAL 60 SECOND,'interrupted',state),answer FROM assistant_skill_trials WHERE user_id=? AND class_id=? AND request_id=? AND `+active, append([]any{p.UserID, p.ClassID, v.ID}, scope(p)[2:]...)...).Scan(&got, &out.State, &out.Answer)
	if err != nil {
		return out, false, readError(err)
	}
	if got != digest {
		return out, false, identity.ErrConflict
	}
	return out, n == 1, nil
}
func (s Store) FinishSkillTrial(ctx context.Context, p identity.Principal, id, state, answer string) error {
	result, err := s.DB.ExecContext(ctx, `UPDATE assistant_skill_trials SET state=?,answer=? WHERE user_id=? AND class_id=? AND request_id=? AND state='running' AND `+active, append([]any{state, answer, p.UserID, p.ClassID, id}, scope(p)[2:]...)...)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n != 1 {
		return identity.ErrConflict
	}
	return err
}
