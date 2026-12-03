// Package semantic ranks a complete, previously authorized source snapshot.
// It does not infer authorization from vectors or perform network/storage IO.
package semantic

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"math"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	ProfileID      = "c9f0e7a6e1f13670d7e123b49401ab39d167c12eda75b91c986b7e16e494066c"
	Dimensions     = 4096
	VectorBytes    = Dimensions * 4
	CandidateLimit = 100
	RRFK           = 60
	MinimumCosine  = 0.65
	MinimumGap     = 0.08
)

var (
	ErrInvalidVector = errors.New("invalid semantic vector")
	ErrInvalidSource = errors.New("invalid semantic source snapshot")
	ErrInvalidQuery  = errors.New("invalid semantic query")
)

type Mode string

const (
	VectorMode Mode = "vector"
	HybridMode Mode = "hybrid"
)

type Vector []float32

// Candidate order must be the frozen stable source order within one trusted
// class/profile/generation. Key and Quote require persistent source validation
// by the repository again before any selected result can leave the service.
type Candidate struct {
	Key    string
	Quote  string
	Vector Vector
}

func validVector(v Vector) bool {
	if len(v) != Dimensions {
		return false
	}
	var sum, correction float64
	for _, value := range v {
		x := float64(value)
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return false
		}
		add(&sum, &correction, x*x)
	}
	return math.Abs(sum+correction-1) <= 1e-5
}

// DecodeVector verifies storage bytes before permitting them into a ranking.
func DecodeVector(raw []byte, digest [32]byte) (Vector, error) {
	if len(raw) != VectorBytes || sha256.Sum256(raw) != digest {
		return nil, ErrInvalidVector
	}
	v := make(Vector, Dimensions)
	for i := range v {
		v[i] = math.Float32frombits(binary.LittleEndian.Uint32(raw[i*4:]))
	}
	if !validVector(v) {
		return nil, ErrInvalidVector
	}
	return v, nil
}

// Neumaier summation preserves small terms in the float64 sum of exact
// products of float32 coordinates. It does not quantize vectors or scores.
func add(sum, correction *float64, value float64) {
	next := *sum + value
	if math.Abs(*sum) >= math.Abs(value) {
		*correction += (*sum - next) + value
	} else {
		*correction += (value - next) + *sum
	}
	*sum = next
}

func dot(a, b Vector) float64 {
	var sum, correction float64
	for i := range a {
		add(&sum, &correction, float64(a[i])*float64(b[i]))
	}
	return sum + correction
}

func validKey(key string) bool {
	if len(key) != 64 {
		return false
	}
	for _, b := range []byte(key) {
		if !(b >= '0' && b <= '9' || b >= 'a' && b <= 'f') {
			return false
		}
	}
	return true
}

type scored struct {
	index int
	score float64
}

// RankObservation contains only aggregate numbers; it cannot carry a source,
// query or vector. It is diagnostic and never participates in ranking.
type RankObservation struct {
	CandidateCount, LiteralCount, SelectedCount int
	Top1, Top10, Gap                            *float64
	Decision                                    string
}

func sortScores(items []scored) {
	sort.Slice(items, func(i, j int) bool {
		if items[i].score != items[j].score {
			return items[i].score > items[j].score
		}
		return items[i].index < items[j].index
	})
}

// Rank returns source indices, never citations or authority. A missing or
// corrupt query/index vector fails the whole operation even when a literal
// match exists. The caller must not convert this failure to an empty success.
func Rank(ctx context.Context, query string, mode Mode, topK int, candidates []Candidate, queryVector Vector) ([]int, error) {
	return rank(ctx, query, mode, topK, candidates, queryVector, nil)
}

func rank(ctx context.Context, query string, mode Mode, topK int, candidates []Candidate, queryVector Vector, observation *RankObservation) ([]int, error) {
	if observation != nil {
		*observation = RankObservation{Decision: "not_ranked", CandidateCount: len(candidates)}
	}
	if query == "" || !utf8.ValidString(query) || strings.TrimSpace(query) != query || utf8.RuneCountInString(query) > 2000 || strings.ContainsFunc(query, unicode.IsControl) || topK < 1 || topK > 10 || mode != VectorMode && mode != HybridMode {
		return nil, ErrInvalidQuery
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(candidates) == 0 {
		if observation != nil {
			observation.Decision = "empty_index"
		}
		return []int{}, nil
	}
	if !validVector(queryVector) {
		return nil, ErrInvalidVector
	}
	seen := make(map[string]bool, len(candidates))
	keyword := make([]int, 0, CandidateLimit)
	vectors := make([]scored, 0, len(candidates))
	for i, c := range candidates {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if !validKey(c.Key) || seen[c.Key] || c.Quote == "" || !utf8.ValidString(c.Quote) {
			return nil, ErrInvalidSource
		}
		seen[c.Key] = true
		if !validVector(c.Vector) {
			return nil, ErrInvalidVector
		}
		if len(keyword) < CandidateLimit && strings.Contains(c.Quote, query) {
			keyword = append(keyword, i)
		}
		vectors = append(vectors, scored{i, dot(c.Vector, queryVector)})
	}
	sortScores(vectors)
	if len(vectors) > CandidateLimit {
		vectors = vectors[:CandidateLimit]
	}
	tenth := float64(0)
	if len(vectors) >= 10 {
		tenth = vectors[9].score
	}
	eligible := vectors[0].score >= MinimumCosine && vectors[0].score-tenth >= MinimumGap
	if observation != nil {
		top, gap := vectors[0].score, vectors[0].score-tenth
		observation.CandidateCount, observation.LiteralCount = len(candidates), len(keyword)
		observation.Top1, observation.Top10, observation.Gap = &top, &tenth, &gap
		switch {
		case top < MinimumCosine:
			observation.Decision = "below_cosine"
		case gap < MinimumGap:
			observation.Decision = "below_gap"
		default:
			observation.Decision = "eligible"
		}
	}
	var selected []scored
	if mode == VectorMode {
		if eligible {
			selected = vectors
		}
	} else {
		weights := make(map[int]float64, len(keyword)+len(vectors))
		for rank, index := range keyword {
			weights[index] = 1 / float64(RRFK+rank+1)
		}
		if eligible {
			for rank, item := range vectors {
				weights[item.index] += 1 / float64(RRFK+rank+1)
			}
		}
		selected = make([]scored, 0, len(weights))
		for index, weight := range weights {
			selected = append(selected, scored{index, weight})
		}
		sortScores(selected)
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(selected) > topK {
		selected = selected[:topK]
	}
	indices := make([]int, len(selected))
	for i, item := range selected {
		indices[i] = item.index
	}
	if observation != nil {
		observation.SelectedCount = len(indices)
	}
	return indices, nil
}
