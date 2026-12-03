package assistant

import (
	"context"
	"strings"
	"unicode"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// Keep the first model-generated topic stable across later follow-up turns.
func (s Store) SaveTitle(ctx context.Context, p identity.Principal, id, title string) error {
	title = strings.TrimSpace(title)
	if title == "" || len([]rune(title)) > 24 || strings.ContainsFunc(title, unicode.IsControl) {
		return nil
	}
	_, err := s.DB.ExecContext(ctx, `INSERT INTO assistant_conversation_titles(conversation_id,title)
 SELECT c.id,? FROM assistant_conversations c WHERE `+owned+`
 ON DUPLICATE KEY UPDATE title=assistant_conversation_titles.title`, append([]any{title}, access(p, id)...)...)
	return err
}

// Historical conversations use their recorded topic where available. This is
// a bounded fallback for conversations without a recorded or generated topic.
func briefTitle(text string) string {
	text = strings.TrimSpace(text)
	for _, prefix := range []string{"请问", "请帮我", "帮我", "能不能", "能否", "可以", "请", "解释一下", "讲解一下"} {
		text = strings.TrimSpace(strings.TrimPrefix(text, prefix))
	}
	if first, _, ok := strings.Cut(text, "？"); ok {
		text = first
	}
	text = strings.Join(strings.Fields(text), " ")
	runes := []rune(text)
	if len(runes) > 24 {
		text = string(runes[:23]) + "…"
	}
	if text == "" {
		return "学习对话"
	}
	return text
}
