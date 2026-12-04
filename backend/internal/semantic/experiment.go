package semantic

// Offline experiments only: no HTTP selection, persistence, provider calls or
// default-policy changes. The caller supplies an already authorized snapshot.
import (
	"context"
	"math"
	"strings"
	"unicode"
)

// ExperimentRank compares one change at a time. "structure" has the unchanged
// ranker and receives separately embedded, structure-aware source inputs.
func ExperimentRank(ctx context.Context, query, variant string, top int, candidates []Candidate, vector Vector) ([]int, error) {
	if variant == "vector" {
		return rankWithPolicy(ctx, query, VectorMode, top, candidates, vector, nil)
	}
	if variant == "baseline" || variant == "structure" {
		return rankWithPolicy(ctx, query, HybridMode, top, candidates, vector, nil)
	}
	if variant != "bm25" && variant != "rerank" {
		return nil, ErrInvalidQuery
	}
	// Keep all original vector/input checks and refusal eligibility. BM25 must
	// not turn an ineligible semantic match into a successful semantic answer.
	var observation RankObservation
	base, err := rankWithPolicy(ctx, query, HybridMode, top, candidates, vector, &observation)
	if err != nil || observation.Decision != "eligible" {
		return base, err
	}
	if len(candidates) > 10000 {
		return nil, ErrInvalidSource
	}
	lexical := bm25(query, candidates)
	vectors := make([]scored, len(candidates))
	for i, c := range candidates {
		vectors[i] = scored{i, dot(c.Vector, vector)}
	}
	sortScores(vectors)
	if len(vectors) > CandidateLimit {
		vectors = vectors[:CandidateLimit]
	}
	sortScores(lexical)
	if len(lexical) > CandidateLimit {
		lexical = lexical[:CandidateLimit]
	}
	scores := map[int]float64{}
	for i, c := range vectors {
		scores[c.index] += 1 / float64(RRFK+i+1)
	}
	for i, c := range lexical {
		scores[c.index] += 1 / float64(RRFK+i+1)
	}
	combined := make([]scored, 0, len(scores))
	for index, score := range scores {
		combined = append(combined, scored{index, score})
	}
	sortScores(combined)
	if variant == "rerank" {
		if len(combined) > 20 {
			combined = combined[:20]
		}
		terms := experimentTerms(query)
		for i := range combined {
			c := candidates[combined[i].index]
			found := experimentTerms(c.Quote)
			coverage := 0
			for word := range terms {
				if found[word] > 0 {
					coverage++
				}
			}
			score := dot(c.Vector, vector)
			if len(terms) > 0 {
				score = .8*score + .2*float64(coverage)/float64(len(terms))
			}
			combined[i].score = score
		}
		sortScores(combined)
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(combined) > top {
		combined = combined[:top]
	}
	result := make([]int, len(combined))
	for i, v := range combined {
		result[i] = v.index
	}
	return result, nil
}

// Chinese character bigrams and Latin/number words; deterministic, no external
// dictionary and no evaluation-question-specific vocabulary.
func experimentTerms(text string) map[string]int {
	result := map[string]int{}
	var word []rune
	var previous rune
	flush := func() {
		if len(word) > 0 {
			result[string(word)]++
			word = nil
		}
	}
	for _, r := range strings.ToLower(text) {
		if unicode.Is(unicode.Han, r) {
			flush()
			if previous != 0 {
				result[string([]rune{previous, r})]++
			}
			previous = r
		} else {
			previous = 0
			if unicode.IsLetter(r) || unicode.IsNumber(r) {
				word = append(word, r)
			} else {
				flush()
			}
		}
	}
	flush()
	return result
}

func bm25(query string, candidates []Candidate) []scored {
	terms := experimentTerms(query)
	df := map[string]int{}
	docs := make([]map[string]int, len(candidates))
	lengths := make([]int, len(candidates))
	total := 0
	for i, c := range candidates {
		docs[i] = experimentTerms(c.Quote)
		for word, n := range docs[i] {
			lengths[i] += n
			if terms[word] > 0 {
				df[word]++
			}
		}
		total += lengths[i]
	}
	if total == 0 {
		return nil
	}
	average := float64(total) / float64(len(candidates))
	out := []scored{}
	for i, doc := range docs {
		score := 0.0
		for word := range terms {
			tf := float64(doc[word])
			if tf == 0 {
				continue
			}
			idf := math.Log(1 + (float64(len(candidates)-df[word])+.5)/(float64(df[word])+.5))
			score += idf * (tf * 2.2) / (tf + 1.2*(.25+.75*float64(lengths[i])/average))
		}
		if score > 0 {
			out = append(out, scored{i, score})
		}
	}
	return out
}
