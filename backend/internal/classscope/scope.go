package classscope

import (
	"context"
)

// Scope is resolved by the server for one request, never accepted as authority
// from a model or browser. Nil means the legacy, unselected classroom context.
type Reference struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}
type Selection struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}
type Scope struct {
	Selection  Selection
	Name       string
	Node       string
	References []Reference
	Skills     []string
	Documents  []DocumentSource
}
type DocumentSource struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Version string `json:"version"`
	Text    string `json:"text"`
	Start   int    `json:"start"`
	End     int    `json:"end"`
}
type key struct{}

func With(ctx context.Context, s *Scope) context.Context { return context.WithValue(ctx, key{}, s) }
func From(ctx context.Context) *Scope                    { s, _ := ctx.Value(key{}).(*Scope); return s }
