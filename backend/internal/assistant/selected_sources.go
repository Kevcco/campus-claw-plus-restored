package assistant

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"strings"
	"unicode"

	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

func ValidSourceReferences(refs []classscope.Reference) bool {
	if len(refs) > 6 {
		return false
	}
	seen := make(map[classscope.Reference]bool)
	for _, ref := range refs {
		if !materials.ValidID(ref.ID) || seen[ref] || (ref.Kind != "text" && ref.Kind != "document" && ref.Kind != "personal") {
			return false
		}
		seen[ref] = true
	}
	return true
}

// Passage chooses a bounded window from the whole file, including later pages.
func Passage(text, question string) (string, int) {
	const width = 650
	content := []rune(text)
	if len(content) <= width {
		return text, 0
	}
	q := []rune(strings.ToLower(question))
	terms := map[string]bool{}
	for i := 1; i < len(q) && len(terms) < 48; i++ {
		if (unicode.IsLetter(q[i-1]) || unicode.IsDigit(q[i-1])) && (unicode.IsLetter(q[i]) || unicode.IsDigit(q[i])) {
			terms[string(q[i-1:i+1])] = true
		}
	}
	best, start := -1, 0
	for pos := 0; pos < len(content); pos += width - 80 {
		chunk := strings.ToLower(string(content[pos:min(pos+width, len(content))]))
		if strings.TrimSpace(chunk) == "" {
			continue
		}
		score := 0
		for term := range terms {
			if strings.Contains(chunk, term) {
				score++
			}
		}
		if score > best {
			best, start = score, pos
		}
	}
	return string(content[start:min(start+width, len(content))]), start
}

// selectedTextBody is also used when rechecking a saved evidence snapshot.
func selectedTextBody(ctx context.Context, q personalMaterialReader, p identity.Principal, kind, id string) (name, body, version string, err error) {
	switch kind {
	case "selected_text":
		args := append([]any{id, p.ClassID, p.Role}, scope(p)[2:]...)
		err = q.QueryRowContext(ctx, `SELECT title,body FROM materials WHERE id=? AND class_id=? AND index_status<>'deleted'
			AND (?='teacher' OR index_status='ready') AND `+active, args...).Scan(&name, &body)
	case "personal_note":
		var item PersonalMaterial
		item, err = personalMaterial(ctx, q, p, id)
		name, body = item.Name, item.Text
	default:
		err = identity.ErrInvalid
	}
	if err != nil {
		return "", "", "", readError(err)
	}
	digest := sha256.Sum256([]byte(name + "\x00" + body))
	return name, body, fmt.Sprintf("%x", digest), nil
}

func checkSelectedText(ctx context.Context, q personalMaterialReader, p identity.Principal, source EvidenceSource) error {
	name, body, version, err := selectedTextBody(ctx, q, p, source.Kind, source.SourceID)
	if err != nil {
		return err
	}
	if name != source.Name || version != source.Version || !strings.Contains(body, source.Text) {
		return identity.ErrConflict
	}
	return nil
}

func (s Store) SelectedSources(ctx context.Context, p identity.Principal, conversation, question string, refs []classscope.Reference, publishedOCR bool) ([]EvidenceSource, error) {
	if err := materials.Readable(p); err != nil {
		return nil, err
	}
	if !ValidSourceReferences(refs) {
		return nil, identity.ErrInvalid
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var n int
	if err = tx.QueryRowContext(ctx, "SELECT 1 FROM assistant_conversations c WHERE "+owned, access(p, conversation)...).Scan(&n); err != nil {
		return nil, readError(err)
	}
	out := make([]EvidenceSource, 0, len(refs))
	for _, ref := range refs {
		source := EvidenceSource{Label: fmt.Sprintf("资料%d", len(out)+1)}
		var body string
		if ref.Kind == "document" {
			if p.Role == "student" {
				err = tx.QueryRowContext(ctx, `SELECT 1 FROM documents WHERE id=? AND class_id=?
					AND (status='ready' OR (? AND status='needs_ocr' AND format IN ('pdf','png','jpeg'))) FOR SHARE`, ref.ID, p.ClassID, publishedOCR).Scan(&n)
				if err != nil {
					return nil, readError(err)
				}
			}
			source.Kind = "course_document"
			source.Name, body, source.Version, err = classscope.DocumentBody(ctx, tx, p.ClassID, ref.ID)
		} else {
			source.Kind = "selected_text"
			if ref.Kind == "personal" {
				source.Kind = "personal_note"
			}
			source.SourceID = ref.ID
			source.Name, body, source.Version, err = selectedTextBody(ctx, tx, p, source.Kind, ref.ID)
		}
		if err != nil {
			return nil, err
		}
		var start int
		source.Text, start = Passage(body, question)
		if strings.TrimSpace(source.Text) == "" {
			return nil, identity.ErrNotFound
		}
		if ref.Kind == "document" {
			source.Document = &classscope.DocumentSource{ID: ref.ID, Name: source.Name, Version: source.Version, Text: source.Text, Start: start, End: start + len([]rune(source.Text))}
		}
		out = append(out, source)
	}
	return out, tx.Commit()
}
