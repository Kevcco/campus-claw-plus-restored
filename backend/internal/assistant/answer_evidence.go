package assistant

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"strings"
	"unicode/utf8"
)

type EvidenceSource struct {
	Label       string                     `json:"label"`
	Kind        string                     `json:"kind"`
	Name        string                     `json:"name"`
	Text        string                     `json:"text"`
	Version     string                     `json:"version"`
	Citation    *materials.Citation        `json:"citation"`
	Document    *classscope.DocumentSource `json:"document,omitempty"`
	SourceID    string                     `json:"source_id,omitempty"`
	Unavailable bool                       `json:"unavailable"`
}
type AnswerCorrection struct {
	AnswerSHA  string `json:"answer_sha256"`
	Reason     string `json:"reason"`
	Correction string `json:"correction"`
	Version    int    `json:"version"`
	State      string `json:"state"`
}
type AnswerEvidence struct {
	Sources    []EvidenceSource  `json:"sources"`
	SourceSHA  string            `json:"source_sha256"`
	AnswerSHA  string            `json:"answer_sha256"`
	Correction *AnswerCorrection `json:"correction"`
}

func evidenceValid(sources []EvidenceSource) bool {
	if sources == nil || len(sources) > 16 {
		return false
	}
	seen := map[string]bool{}
	for i, s := range sources {
		if s.Unavailable || s.Label != fmt.Sprintf("资料%d", i+1) || seen[s.Label] || !materials.Text(s.Name, 1, 200) || !utf8.ValidString(s.Text) || strings.TrimSpace(s.Text) == "" || utf8.RuneCountInString(s.Text) > 2000 {
			return false
		}
		seen[s.Label] = true
		if s.Kind != "course_document" && s.Document != nil {
			return false
		}
		selectedText := s.Kind == "selected_text" || s.Kind == "personal_note"
		if selectedText && !materials.ValidID(s.SourceID) || !selectedText && s.SourceID != "" {
			return false
		}
		if s.Kind == "class_material" {
			c := s.Citation
			if c == nil || !materials.ValidID(c.MaterialID) || !materials.ValidID(c.ChunkID) || c.MaterialVersion < 1 || c.Ordinal < 0 || c.CharStart < 0 || c.CharEnd-c.CharStart != utf8.RuneCountInString(c.Quote) || c.Quote != s.Text || c.Title != s.Name || c.URL != "/api/v1/materials/"+c.MaterialID || s.Version != fmt.Sprint(c.MaterialVersion) {
				return false
			}
		} else if s.Kind == "course_document" {
			d := s.Document
			if d == nil || !materials.ValidID(d.ID) || d.Start < 0 || d.End-d.Start != utf8.RuneCountInString(s.Text) || d.Text != s.Text || d.Name != s.Name || d.Version != s.Version || s.Citation != nil {
				return false
			}
			b, e := hex.DecodeString(s.Version)
			if e != nil || len(b) != 32 {
				return false
			}
		} else if s.Kind == "personal_file" || selectedText {
			b, e := hex.DecodeString(s.Version)
			if e != nil || len(b) != 32 || s.Citation != nil {
				return false
			}
		} else {
			return false
		}
	}
	return true
}

// Only server-selected excerpts are accepted. The immutable snapshot is saved
// before model dispatch; source text, offsets, class and version are rechecked.
func (s Store) RecordEvidence(ctx context.Context, p identity.Principal, turn Turn, sources []EvidenceSource) error {
	if !evidenceValid(sources) {
		return identity.ErrInvalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var n int
	if e = tx.QueryRowContext(ctx, `SELECT 1 FROM assistant_turns t JOIN assistant_conversations c ON c.id=t.conversation_id WHERE t.id=? AND t.status='generating' AND t.deadline_at>UTC_TIMESTAMP(3) AND `+owned+` FOR UPDATE`, append([]any{turn.ID}, access(p, turn.ConversationID)...)...).Scan(&n); e != nil {
		return readError(e)
	}
	for _, source := range sources {
		if source.SourceID != "" {
			if e = checkSelectedText(ctx, tx, p, source); e != nil {
				return e
			}
		}
		if source.Document != nil {
			if e = classscope.CheckDocument(ctx, tx, p.ClassID, *source.Document); e != nil {
				return e
			}
		}
		if c := source.Citation; c != nil {
			var quote, title string
			var start, end int
			e = tx.QueryRowContext(ctx, `SELECT ch.quote,m.title,ch.char_start,ch.char_end FROM material_chunks ch JOIN materials m ON m.id=ch.material_id AND m.class_id=ch.class_id AND m.version=ch.material_version WHERE ch.id=? AND ch.material_id=? AND ch.class_id=? AND ch.material_version=? AND ch.ordinal=? AND m.index_status='ready'`, c.ChunkID, c.MaterialID, p.ClassID, c.MaterialVersion, c.Ordinal).Scan(&quote, &title, &start, &end)
			if e != nil {
				return readError(e)
			}
			runes := []rune(quote)
			from, to := c.CharStart-start, c.CharEnd-start
			if title != c.Title || from < 0 || to > len(runes) || c.CharEnd > end || string(runes[from:to]) != c.Quote {
				return identity.ErrConflict
			}
		}
	}
	raw, e := json.Marshal(sources)
	if e != nil {
		return e
	}
	digest := sha256.Sum256(raw)
	if _, e = tx.ExecContext(ctx, `INSERT INTO assistant_answer_evidence(turn_id,sources,source_digest) VALUES(?,?,?)`, turn.ID, raw, digest[:]); e != nil {
		return e
	}
	return tx.Commit()
}

func (s Store) Evidence(ctx context.Context, p identity.Principal, conversation, turn string) (*AnswerEvidence, error) {
	// Reuse the existing owner/session check. A teacher gets no privileged view
	// of another person's chat, even when both belong to the same class.
	row, e := s.Get(ctx, p, conversation, turn)
	if e != nil {
		return nil, e
	}
	var raw, digest []byte
	e = s.DB.QueryRowContext(ctx, `SELECT ev.sources,ev.source_digest FROM assistant_answer_evidence ev JOIN assistant_turns t ON t.id=ev.turn_id JOIN assistant_conversations c ON c.id=t.conversation_id WHERE t.id=? AND `+owned, append([]any{turn}, access(p, conversation)...)...).Scan(&raw, &digest)
	if errors.Is(e, sql.ErrNoRows) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	out := &AnswerEvidence{SourceSHA: hex.EncodeToString(digest)}
	hash := sha256.Sum256([]byte(row.Text))
	out.AnswerSHA = hex.EncodeToString(hash[:])
	if e = json.Unmarshal(raw, &out.Sources); e != nil || !evidenceValid(out.Sources) {
		return nil, identity.ErrUnavailable
	}
	canonical, e := json.Marshal(out.Sources)
	if e != nil {
		return nil, e
	}
	check := sha256.Sum256(canonical)
	if len(digest) != 32 || hex.EncodeToString(check[:]) != out.SourceSHA {
		return nil, identity.ErrUnavailable
	}
	for i, source := range out.Sources {
		if source.SourceID != "" {
			err := checkSelectedText(ctx, s.DB, p, source)
			if err != nil {
				if !errors.Is(err, identity.ErrNotFound) && !errors.Is(err, identity.ErrConflict) {
					return nil, err
				}
				out.Sources[i] = EvidenceSource{Label: source.Label, Kind: source.Kind, Name: "资料已不可访问", Unavailable: true}
			}
		}
		if source.Document != nil {
			tx, err := s.DB.BeginTx(ctx, nil)
			if err != nil {
				return nil, err
			}
			err = classscope.CheckDocument(ctx, tx, p.ClassID, *source.Document)
			tx.Rollback()
			if err != nil {
				if !errors.Is(err, identity.ErrNotFound) && !errors.Is(err, identity.ErrConflict) {
					return nil, err
				}
				out.Sources[i] = EvidenceSource{Label: source.Label, Kind: source.Kind, Name: "资料已不可访问", Unavailable: true}
			}
		}
		if c := source.Citation; c != nil {
			var quote string
			var start int
			e = s.DB.QueryRowContext(ctx, `SELECT ch.quote,ch.char_start FROM material_chunks ch JOIN materials m ON m.id=ch.material_id AND m.class_id=ch.class_id AND m.version=ch.material_version WHERE ch.id=? AND ch.material_id=? AND ch.class_id=? AND ch.material_version=? AND m.index_status='ready' AND `+active, append([]any{c.ChunkID, c.MaterialID, p.ClassID, c.MaterialVersion}, scope(p)[2:]...)...).Scan(&quote, &start)
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				return nil, e
			}
			r := []rune(quote)
			from, to := c.CharStart-start, c.CharEnd-start
			if e != nil || from < 0 || to > len(r) || from > to || string(r[from:to]) != source.Text {
				out.Sources[i] = EvidenceSource{Label: source.Label, Kind: source.Kind, Name: "资料已不可访问", Unavailable: true}
			}
		}
	}
	var correction AnswerCorrection
	var answerDigest []byte
	e = s.DB.QueryRowContext(ctx, `SELECT cr.answer_digest,cr.reason,cr.correction,cr.version,cr.state FROM assistant_answer_corrections cr JOIN assistant_turns t ON t.id=cr.turn_id JOIN assistant_conversations c ON c.id=t.conversation_id WHERE cr.turn_id=? AND `+owned, append([]any{turn}, access(p, conversation)...)...).Scan(&answerDigest, &correction.Reason, &correction.Correction, &correction.Version, &correction.State)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return nil, e
	}
	if e == nil {
		correction.AnswerSHA = hex.EncodeToString(answerDigest)
		out.Correction = &correction
	}
	return out, nil
}

func (s Store) CorrectAnswer(ctx context.Context, p identity.Principal, conversation, turn string, in AnswerCorrection) error {
	if p.Role != "teacher" {
		return identity.ErrForbidden
	}
	h, e := hex.DecodeString(in.AnswerSHA)
	if e != nil || len(h) != 32 || in.Version < 0 || in.Version > 2147483647 || !utf8.ValidString(in.Reason) || !utf8.ValidString(in.Correction) || strings.TrimSpace(in.Reason) == "" || utf8.RuneCountInString(in.Reason) > 1200 || strings.TrimSpace(in.Correction) == "" || utf8.RuneCountInString(in.Correction) > 4000 || in.State != "pending" {
		return identity.ErrInvalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var answer string
	var sourceDigest []byte
	e = tx.QueryRowContext(ctx, `SELECT t.body,ev.source_digest FROM assistant_turns t JOIN assistant_conversations c ON c.id=t.conversation_id JOIN assistant_answer_evidence ev ON ev.turn_id=t.id JOIN users owner ON owner.id=c.user_id WHERE t.id=? AND t.status='completed' AND owner.role='teacher' AND `+owned+` FOR UPDATE`, append([]any{turn}, access(p, conversation)...)...).Scan(&answer, &sourceDigest)
	if e != nil {
		return readError(e)
	}
	digest := sha256.Sum256([]byte(answer))
	if hex.EncodeToString(digest[:]) != in.AnswerSHA {
		return identity.ErrConflict
	}
	var version int
	e = tx.QueryRowContext(ctx, `SELECT version FROM assistant_answer_corrections WHERE turn_id=? FOR UPDATE`, turn).Scan(&version)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return e
	}
	if version != in.Version {
		return identity.ErrConflict
	}
	if version == 0 {
		_, e = tx.ExecContext(ctx, `INSERT INTO assistant_answer_corrections(turn_id,teacher_id,class_id,answer_digest,source_digest,reason,correction) VALUES(?,?,?,?,?,?,?)`, turn, p.UserID, p.ClassID, digest[:], sourceDigest, in.Reason, in.Correction)
	} else {
		_, e = tx.ExecContext(ctx, `UPDATE assistant_answer_corrections SET reason=?,correction=?,version=version+1 WHERE turn_id=? AND version=?`, in.Reason, in.Correction, turn, version)
	}
	if e != nil {
		return e
	}
	return tx.Commit()
}
