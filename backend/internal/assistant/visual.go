package assistant

import (
	"context"
	"crypto/sha256"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type VisualOriginal struct {
	ID   string
	Data []byte
}

// No public file URL or caller-selected IDs: only originals attached to this
// owner's conversation under the still-current session and class membership.
func (s Store) VisualOriginals(ctx context.Context, p identity.Principal, id string) ([]VisualOriginal, error) {
	if err := s.Owns(ctx, p, id); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT f.id,v.original FROM assistant_visual_originals v JOIN assistant_files f ON f.id=v.file_id JOIN assistant_conversations c ON c.id=f.conversation_id WHERE `+owned+` ORDER BY f.id LIMIT 7`, access(p, id)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []VisualOriginal{}
	for rows.Next() {
		var file string
		var data []byte
		if err = rows.Scan(&file, &data); err != nil {
			return nil, err
		}
		digest := sha256.Sum256([]byte("assistant-file:" + id + ":" + file))
		out = append(out, VisualOriginal{fmt.Sprintf("%x", digest[:16]), data})
	}
	if len(out) > 6 {
		return nil, identity.ErrInvalid
	}
	return out, rows.Err()
}
