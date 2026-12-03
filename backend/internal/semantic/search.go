package semantic

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

var ErrIndexLag = errors.New("semantic index lagging")

// query-latency-v3: user-approved waiting limits; document and other APIs keep
// their existing independent budgets. A shorter caller deadline takes priority.
const QueryModelTimeout = 10 * time.Second
const SearchTimeout = 11 * time.Second

type RateError struct{ Seconds int }

func (*RateError) Error() string { return "RATE_LIMITED" }

type Index struct {
	Snapshot   Snapshot
	Version    string
	Candidates []Candidate
}

type SearchResult struct {
	Mode         Mode       `json:"mode"`
	IndexVersion string     `json:"index_version"`
	Items        []Citation `json:"items"`
}

type SearchRepository interface {
	AdmitSemanticQuery(context.Context, identity.Principal) error
	LoadSemanticIndex(context.Context, identity.Principal) (Index, error)
	VerifySemanticIndex(context.Context, identity.Principal, Index, []string) ([]Citation, error)
}

type SearchService struct {
	Repo  SearchRepository
	Model Embeddings
}

type SearchObservation struct {
	Rank                                                              RankObservation
	AdmissionMS, LoadMS, ModelMS, RankMS, VerifyMS, IndexMS, SearchMS float64
	Success                                                           bool
}

func observeSearch(callback func(SearchObservation), value SearchObservation) {
	if callback == nil {
		return
	}
	// A broken diagnostic consumer must not turn a settled request into failure.
	defer func() { _ = recover() }()
	callback(value)
}

func (s *SearchService) Search(ctx context.Context, p identity.Principal, q string, mode Mode, top int) (SearchResult, error) {
	return s.SearchObserved(ctx, p, q, mode, top, nil)
}

func (s *SearchService) SearchObserved(ctx context.Context, p identity.Principal, q string, mode Mode, top int, callback func(SearchObservation)) (out SearchResult, err error) {
	started := time.Now()
	observation := SearchObservation{Rank: RankObservation{Decision: "not_ranked"}}
	defer func() {
		observation.SearchMS = float64(time.Since(started).Microseconds()) / 1000
		observation.IndexMS = observation.LoadMS + observation.RankMS + observation.VerifyMS
		observation.Success = err == nil && (out.Mode == VectorMode || out.Mode == HybridMode)
		observeSearch(callback, observation)
	}()
	if err := materials.Readable(p); err != nil {
		return SearchResult{}, err
	}
	q = strings.TrimSpace(q)
	if !materials.Text(q, 1, 2000) || top < 1 || top > 10 || mode != VectorMode && mode != HybridMode {
		return SearchResult{}, identity.ErrInvalid
	}
	ctx = identity.WithModelPrincipal(ctx, p)
	ctx, cancel := context.WithTimeout(ctx, SearchTimeout)
	defer cancel()
	fail := func(err error) (SearchResult, error) {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return SearchResult{}, identity.ErrTimeout
		}
		return SearchResult{}, err
	}
	phase := time.Now()
	err = s.Repo.AdmitSemanticQuery(ctx, p)
	observation.AdmissionMS = float64(time.Since(phase).Microseconds()) / 1000
	if err != nil {
		return fail(err)
	}
	phase = time.Now()
	index, err := s.Repo.LoadSemanticIndex(ctx, p)
	observation.LoadMS = float64(time.Since(phase).Microseconds()) / 1000
	if err != nil {
		return fail(err)
	}
	observation.Rank.CandidateCount = len(index.Candidates)
	keys := []string{}
	if len(index.Candidates) > 0 {
		if s.Model == nil {
			return SearchResult{}, identity.ErrUnavailable
		}
		var nonce [16]byte
		if _, err = rand.Read(nonce[:]); err != nil {
			return SearchResult{}, identity.ErrUnavailable
		}
		attempt := hex.EncodeToString(nonce[:])
		phase = time.Now()
		batch, e := s.Model.Embed(ctx, EmbeddingRequest{AttemptID: attempt, ProfileID: ProfileID, Purpose: "query", Inputs: []string{QueryInstruction + q}})
		observation.ModelMS = float64(time.Since(phase).Microseconds()) / 1000
		if e != nil {
			if errors.Is(e, identity.ErrPersonalModel) {
				return SearchResult{}, e
			}
			if errors.Is(e, context.DeadlineExceeded) || ctx.Err() != nil {
				return fail(e)
			}
			return SearchResult{}, identity.ErrUnavailable
		}
		if batch.AttemptID != attempt || len(batch.Artifacts) != 1 {
			return SearchResult{}, identity.ErrUnavailable
		}
		// Verify raw artifacts at the domain boundary too, never trusting an
		// adapter-provided convenience vector over the receipt-bound bytes.
		query, e := DecodeVector(batch.Artifacts[0].Bytes, batch.Artifacts[0].Digest)
		if e != nil {
			return SearchResult{}, identity.ErrUnavailable
		}
		phase = time.Now()
		selected, e := rankWithPolicy(ctx, q, mode, top, index.Candidates, query, &observation.Rank)
		observation.RankMS = float64(time.Since(phase).Microseconds()) / 1000
		if e != nil {
			return fail(identityOrUnavailable(e))
		}
		for _, i := range selected {
			keys = append(keys, index.Candidates[i].Key)
		}
	} else {
		observation.Rank.Decision = "empty_index"
	}
	phase = time.Now()
	items, err := s.Repo.VerifySemanticIndex(ctx, p, index, keys)
	observation.VerifyMS = float64(time.Since(phase).Microseconds()) / 1000
	if err != nil {
		return fail(err)
	}
	if err = ctx.Err(); err != nil {
		return fail(err)
	}
	return SearchResult{mode, index.Version, items}, nil
}

func identityOrUnavailable(err error) error {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return identity.ErrUnavailable
}

// The canonical identity is independently SHA-bound to the frozen profile.
// It is stored with each profile; no environment can change these parameters.
const profileIdentity = `{"dimensions":4096,"document_input":"title+LF+authoritative quote","fusion":{"candidate_limit":100,"k":60,"method":"equal-RRF"},"model":"qwen/qwen3-embedding-8b","no_answer":{"cosine":0.65,"top1_minus_top10":0.08},"normalization":"L2-f32","provider":"nebius/bf16","query_instruction":"Instruct: Given a course question, retrieve passages from the course materials that directly support its answer.\nQuery:","query_vector_cache":false,"similarity":"exact-cosine-f64","source_version":"ready-parsed-v1/published-reviewed-ocr-v2+","storage":"mysql-f32le-exact-v1","version":"semantic-qwen8b-nebius-bf16-v1"}`

func ProfileIdentity() []byte { return []byte(profileIdentity) }
func ValidProfileIdentity(raw []byte) bool {
	var data map[string]any
	if strictjson.Decode(raw, &data) != nil {
		return false
	}
	canonical, err := canonicalJSON(data)
	return err == nil && hashText(string(canonical)) == ProfileID
}
