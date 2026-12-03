package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type PersonalItem struct {
	Name    string        `json:"name"`
	Value   string        `json:"value"`
	Enabled bool          `json:"enabled"`
	Package *SkillPackage `json:"package,omitempty"`
}
type Profile struct {
	VisualMode string         `json:"visual_mode,omitempty"`
	Version    int            `json:"version"`
	Prompt     string         `json:"prompt"`
	Grade      string         `json:"grade"`
	Progress   string         `json:"progress"`
	Topics     string         `json:"topics"`
	Skills     []PersonalItem `json:"skills"`
	Tools      []PersonalItem `json:"tools"`
}

func DefaultProfile() Profile {
	return Profile{Prompt: "用中文讲解，先了解我的思路，再用例子帮助我理解。", Skills: []PersonalItem{{Name: "逐步讲解", Value: "把复杂的知识分成几步，最后给一道巩固练习。", Enabled: true}}, Tools: []PersonalItem{{Name: "核对算式", Value: "check-arithmetic-step", Enabled: true}}}
}
func (v Profile) Valid() bool {
	if v.VisualMode != "" && v.VisualMode != "ocr" && v.VisualMode != "vision" {
		return false
	}
	if v.Version < 0 || utf8.RuneCountInString(v.Prompt) > 1000 || v.Skills == nil || v.Tools == nil || len(v.Skills) > 16 || len(v.Tools) > 16 {
		return false
	}
	for _, s := range []string{v.Grade, v.Progress, v.Topics} {
		if utf8.RuneCountInString(s) > 320 {
			return false
		}
	}
	activeSkillLength := 0
	for i, group := range [][]PersonalItem{v.Skills, v.Tools} {
		limit := 400
		if i == 0 {
			limit = 12000
		}
		names := map[string]bool{}
		for _, item := range group {
			if item.Package != nil && (i != 0 || !item.Package.Valid()) {
				return false
			}
			_, _, remote := classroommcp.Reference(item.Value)
			if strings.TrimSpace(item.Name) == "" || names[item.Name] || utf8.RuneCountInString(item.Name) > 60 || strings.TrimSpace(item.Value) == "" || utf8.RuneCountInString(item.Value) > limit || i == 1 && item.Value != "check-arithmetic-step" && !remote {
				return false
			}
			names[item.Name] = true
			if i == 0 && item.Enabled {
				activeSkillLength += utf8.RuneCountInString(item.Value)
			}
		}
	}
	return activeSkillLength <= 12000
}
func scope(p identity.Principal) []any {
	return []any{p.UserID, p.ClassID, p.SessionID, p.UserID, p.ClassID, p.SessionVersion}
}

func (s Store) Profile(ctx context.Context, p identity.Principal) (Profile, error) {
	var raw []byte
	var n sql.NullInt64
	err := s.DB.QueryRowContext(ctx, "SELECT f.preferences,f.version FROM (SELECT ? AS user_id, ? AS class_id) a LEFT JOIN assistant_profiles f USING(user_id,class_id) WHERE "+active, scope(p)...).Scan(&raw, &n)
	if err != nil {
		return Profile{}, readError(err)
	}
	if !n.Valid {
		return legacySkills(defaultProfileForRole(p.Role), p), nil
	}
	var out Profile
	if err = json.Unmarshal(raw, &out); err != nil {
		return out, err
	}
	out.Version = int(n.Int64)
	return legacySkills(out, p), nil
}
func (s Store) SaveProfile(ctx context.Context, p identity.Principal, v Profile) (Profile, error) {
	if !v.Valid() {
		return Profile{}, identity.ErrInvalid
	}
	old, err := s.Profile(ctx, p)
	if err != nil {
		return Profile{}, err
	}
	if old.Version != v.Version {
		return Profile{}, identity.ErrConflict
	}
	v, snapshots, err := prepareSkills(old, v, p)
	if err != nil {
		return Profile{}, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Profile{}, err
	}
	defer tx.Rollback()
	raw, err := json.Marshal(v)
	if err != nil {
		return Profile{}, err
	}
	var result sql.Result
	args := scope(p)
	if v.Version == 0 {
		result, err = tx.ExecContext(ctx, "INSERT INTO assistant_profiles(user_id,class_id,preferences,version) SELECT ?,?,?,1 WHERE "+active, append([]any{p.UserID, p.ClassID, string(raw)}, args[2:]...)...)
	} else {
		result, err = tx.ExecContext(ctx, "UPDATE assistant_profiles SET preferences=?,version=version+1 WHERE version=? AND user_id=? AND class_id=? AND "+active, append([]any{string(raw), v.Version}, args...)...)
	}
	var duplicate *mysql.MySQLError
	if errors.As(err, &duplicate) && duplicate.Number == 1062 {
		return Profile{}, identity.ErrConflict
	}
	if err != nil {
		return Profile{}, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return Profile{}, err
	}
	if n != 1 {
		return Profile{}, identity.ErrConflict
	}
	for _, item := range snapshots {
		body, e := json.Marshal(item)
		if e != nil {
			return Profile{}, e
		}
		_, e = tx.ExecContext(ctx, `INSERT INTO assistant_skill_versions(user_id,class_id,skill_id,version,body) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE skill_id=skill_id`, p.UserID, p.ClassID, item.Package.ID, item.Package.Version, string(body))
		if e != nil {
			return Profile{}, e
		}
	}
	if err = tx.Commit(); err != nil {
		return Profile{}, err
	}
	v.Version++
	return v, nil
}

type ConversationSummary struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type HistoryRow struct {
 ErrorCode string `json:"error_code,omitempty"`
	Skills   []SkillSelection `json:"skills"`
	ID       string           `json:"id"`
	Question string           `json:"question"`
	Answer   string           `json:"answer"`
	Status   string           `json:"status"`
}
type Attachment struct {
	Name string `json:"name"`
	Text string `json:"-"`
}

func (s Store) Conversations(ctx context.Context, p identity.Principal, before string) ([]ConversationSummary, error) {
	args := append(scope(p), before, before)
	rows, err := s.DB.QueryContext(ctx, `SELECT c.id,COALESCE((SELECT title FROM assistant_conversation_titles WHERE conversation_id=c.id),(SELECT n.topic FROM assistant_learning_notes n WHERE n.user_id=c.user_id AND n.class_id=c.class_id AND NOT n.hidden AND n.source=CONCAT('对话 · ',c.id) ORDER BY n.topic LIMIT 1),(SELECT LEFT(q.question,60) FROM assistant_turns t JOIN assistant_questions q ON q.turn_id=t.id WHERE t.conversation_id=c.id ORDER BY t.id LIMIT 1),'历史会话') FROM assistant_conversations c WHERE c.user_id=? AND c.class_id=? AND `+active+" AND (?='0' OR c.id<?) ORDER BY c.id DESC LIMIT 20", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ConversationSummary{}
	for rows.Next() {
		var v ConversationSummary
		if err = rows.Scan(&v.ID, &v.Title); err != nil {
			return nil, err
		}
		v.Title = briefTitle(v.Title)
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) History(ctx context.Context, p identity.Principal, id, before string, limit int) ([]HistoryRow, error) {
	if err := s.Owns(ctx, p, id); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, "SELECT t.id,COALESCE(q.question,''),t.body,t.status,COALESCE(t.error_code,''),sk.selection FROM assistant_turns t JOIN assistant_conversations c ON c.id=t.conversation_id LEFT JOIN assistant_questions q ON q.turn_id=t.id LEFT JOIN assistant_turn_skills sk ON sk.turn_id=t.id WHERE "+owned+" AND (?='0' OR t.id<?) ORDER BY t.id DESC LIMIT ?", append(access(p, id), before, before, limit)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []HistoryRow{}
	for rows.Next() {
		var v HistoryRow
		var selection []byte
		if err = rows.Scan(&v.ID, &v.Question, &v.Answer, &v.Status, &v.ErrorCode, &selection); err != nil {
			return nil, err
		}
		if len(selection) > 0 {
			if err = json.Unmarshal(selection, &v.Skills); err != nil {
				return nil, err
			}
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) Files(ctx context.Context, p identity.Principal, id string) ([]Attachment, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT f.name,f.body FROM assistant_files f JOIN assistant_conversations c ON c.id=f.conversation_id WHERE "+owned+" ORDER BY f.id", access(p, id)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Attachment{}
	for rows.Next() {
		var v Attachment
		if err = rows.Scan(&v.Name, &v.Text); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) Attach(ctx context.Context, p identity.Principal, id, name, body string) error {
	return s.AttachOriginal(ctx, p, id, name, body, nil)
}
func (s Store) AttachOriginal(ctx context.Context, p identity.Principal, id, name, body string, original []byte) error {
	if len(original) > 4<<20 {
		return identity.ErrInvalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var n int
	if err = tx.QueryRowContext(ctx, "SELECT 1 FROM assistant_conversations c WHERE "+owned+" FOR UPDATE", access(p, id)...).Scan(&n); err != nil {
		return readError(err)
	}
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM assistant_files WHERE conversation_id=?", id).Scan(&n); err != nil {
		return err
	}
	if n >= 6 {
		return identity.ErrConflict
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO assistant_files(conversation_id,name,body) VALUES (?,?,?)", id, name, body)
	if err != nil {
		return err
	}
	if len(original) > 0 {
		fileID, e := result.LastInsertId()
		if e != nil {
			return e
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO assistant_visual_originals(file_id,original) VALUES(?,?)", fileID, original); e != nil {
			return e
		}
	}
	return tx.Commit()
}
