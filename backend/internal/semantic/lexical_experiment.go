package semantic

// ExperimentLexical measures a separate lexical retrieval channel. It is not
// wired into SearchService, and never bypasses the production vector/refusal
// policy. Candidates must already be authorized by the offline caller.
import (
	"context"
	"strings"
	"unicode"
	"unicode/utf8"
)

func ExperimentLexical(ctx context.Context, query, variant string, top int, candidates []Candidate) ([]int, error) {
	if query == "" || !utf8.ValidString(query) || strings.TrimSpace(query) != query || utf8.RuneCountInString(query) > 2000 || strings.ContainsFunc(query, unicode.IsControl) || top < 1 || top > 10 || variant != "literal" && variant != "bm25" {
		return nil, ErrInvalidQuery
	}
	if len(candidates) > 1000 {
		return nil, ErrInvalidSource
	}
	seen, size := map[string]bool{}, 0
	for _, c := range candidates {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		size += len(c.Quote)
		if !validKey(c.Key) || seen[c.Key] || c.Quote == "" || !utf8.ValidString(c.Quote) || len(c.Quote) > 48000 || size > 4<<20 {
			return nil, ErrInvalidSource
		}
		seen[c.Key] = true
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	out := []int{}
	if variant == "literal" {
		for i, c := range candidates {
			if strings.Contains(c.Quote, query) {
				out = append(out, i)
			}
			if len(out) == top {
				break
			}
		}
	} else {
		rows := bm25(query, candidates)
		sortScores(rows)
		for _, row := range rows[:min(top, len(rows))] {
			out = append(out, row.index)
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
