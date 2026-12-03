package semantic

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type searchRepoFixture struct {
	calls                        []string
	index                        Index
	admitErr, loadErr, verifyErr error
	keys                         []string
}

func (r *searchRepoFixture) AdmitSemanticQuery(context.Context, identity.Principal) error {
	r.calls = append(r.calls, "admit")
	return r.admitErr
}
func (r *searchRepoFixture) LoadSemanticIndex(context.Context, identity.Principal) (Index, error) {
	r.calls = append(r.calls, "load")
	return r.index, r.loadErr
}
func (r *searchRepoFixture) VerifySemanticIndex(_ context.Context, _ identity.Principal, _ Index, keys []string) ([]Citation, error) {
	r.calls = append(r.calls, "verify")
	r.keys = keys
	if r.verifyErr != nil {
		return nil, r.verifyErr
	}
	out := []Citation{}
	for _, key := range keys {
		for _, s := range r.index.Snapshot.Sources {
			if s.Key == key {
				out = append(out, s.Citation)
			}
		}
	}
	return out, nil
}

type searchModelFixture struct {
	calls []EmbeddingRequest
	run   func(context.Context, EmbeddingRequest) (EmbeddingBatch, error)
}

func (m *searchModelFixture) Embed(ctx context.Context, r EmbeddingRequest) (EmbeddingBatch, error) {
	m.calls = append(m.calls, r)
	if m.run != nil {
		return m.run(ctx, r)
	}
	raw := make([]byte, VectorBytes)
	binary.LittleEndian.PutUint32(raw, 0x3f800000)
	return EmbeddingBatch{AttemptID: r.AttemptID, Artifacts: []EmbeddingArtifact{{Bytes: raw, Digest: sha256.Sum256(raw)}}}, nil
}
func searchFixture(t *testing.T) (*SearchService, *searchRepoFixture, *searchModelFixture, identity.Principal) {
	t.Helper()
	source := parsedFixture(t, "1", "1")
	snapshot, err := NewSnapshot("1", 1, []Source{source})
	if err != nil {
		t.Fatal(err)
	}
	v := make(Vector, Dimensions)
	v[0] = 1
	r := &searchRepoFixture{index: Index{snapshot, strings.Repeat("a", 64), []Candidate{{Key: source.Key, Quote: source.Citation.Parsed.Quote, Vector: v}}}}
	m := &searchModelFixture{}
	return &SearchService{Repo: r, Model: m}, r, m, identity.Principal{UserID: "1", ClassID: "1", SessionID: "trusted-domain-fixture", Role: "student"}
}

func TestDI24SearchOrdersQuotaIndexModelAndFreshVerification(t *testing.T) {
	s, r, m, p := searchFixture(t)
	for _, mode := range []Mode{VectorMode, HybridMode} {
		out, err := s.Search(context.Background(), p, "　文　", mode, 1)
		if err != nil || len(out.Items) != 1 || out.Mode != mode || out.IndexVersion != r.index.Version {
			t.Fatal("search", err)
		}
		if strings.Join(r.calls, ",") != "admit,load,verify" {
			t.Fatal("order", r.calls)
		}
		r.calls = nil
	}
	if len(m.calls) != 2 || m.calls[0].AttemptID == m.calls[1].AttemptID || m.calls[0].Inputs[0] != QueryInstruction+"文" || m.calls[0].Purpose != "query" || m.calls[0].ProfileID != ProfileID {
		t.Fatal("query receipt/input/cache boundary")
	}
	observed, _, _, principal := searchFixture(t)
	count := 0
	result, e := observed.SearchObserved(context.Background(), principal, "文", VectorMode, 1, func(value SearchObservation) {
		count++
		if !value.Success || value.Rank.Decision != "eligible" || value.Rank.SelectedCount != 1 || value.Rank.Top1 == nil || *value.Rank.Top1 != 1 || value.IndexMS != value.LoadMS+value.RankMS+value.VerifyMS || value.SearchMS < value.IndexMS+value.ModelMS+value.AdmissionMS {
			t.Fatal("numeric phases", value)
		}
	})
	if e != nil || len(result.Items) != 1 || count != 1 {
		t.Fatal("observed search changed", e, count)
	}
	if result, e = observed.SearchObserved(context.Background(), principal, "文", VectorMode, 1, func(SearchObservation) { panic("broken observer") }); e != nil || len(result.Items) != 1 {
		t.Fatal("observer changed settled success", e)
	}
}

func TestDI24SearchRejectsBeforeDispatchAndCountsDependencyFailures(t *testing.T) {
	for _, bad := range []struct {
		q    string
		mode Mode
		top  int
	}{{"　", VectorMode, 1}, {"x\x00", VectorMode, 1}, {"x", Mode("keyword"), 1}, {"x", HybridMode, 11}} {
		s, r, m, p := searchFixture(t)
		if _, err := s.Search(context.Background(), p, bad.q, bad.mode, bad.top); !errors.Is(err, identity.ErrInvalid) || len(r.calls) != 0 || len(m.calls) != 0 {
			t.Fatal("invalid side effect")
		}
	}
	s, r, m, p := searchFixture(t)
	r.admitErr = &RateError{Seconds: 60}
	if _, err := s.Search(context.Background(), p, "文", VectorMode, 1); err != r.admitErr || len(r.calls) != 1 || len(m.calls) != 0 {
		t.Fatal("quota dispatched")
	}
	s, r, m, p = searchFixture(t)
	r.loadErr = errors.Join(ErrIndexLag, identity.ErrUnavailable)
	if _, err := s.Search(context.Background(), p, "文", VectorMode, 1); !errors.Is(err, ErrIndexLag) || len(r.calls) != 2 || len(m.calls) != 0 {
		t.Fatal("index error became empty/fallback")
	}
	s, r, m, p = searchFixture(t)
	r.admitErr = identity.ErrUnauthenticated
	if _, err := s.Search(context.Background(), p, "文", HybridMode, 1); err != identity.ErrUnauthenticated || len(m.calls) != 0 {
		t.Fatal("unauthorized dispatch")
	}
}

func TestDI22SearchRechecksAfterModelAndRejectsInvalidArtifacts(t *testing.T) {
	s, r, m, p := searchFixture(t)
	m.run = func(_ context.Context, input EmbeddingRequest) (EmbeddingBatch, error) {
		r.verifyErr = identity.ErrUnauthenticated
		raw := make([]byte, VectorBytes)
		binary.LittleEndian.PutUint32(raw, 0x3f800000)
		return EmbeddingBatch{AttemptID: input.AttemptID, Artifacts: []EmbeddingArtifact{{Bytes: raw, Digest: sha256.Sum256(raw)}}}, nil
	}
	if out, err := s.Search(context.Background(), p, "文", VectorMode, 1); err != identity.ErrUnauthenticated || out.Items != nil || len(r.keys) != 1 {
		t.Fatal("stale session returned citations")
	}
	s, r, m, p = searchFixture(t)
	m.run = func(_ context.Context, input EmbeddingRequest) (EmbeddingBatch, error) {
		return EmbeddingBatch{AttemptID: input.AttemptID, Artifacts: []EmbeddingArtifact{{Vector: make(Vector, Dimensions)}}}, nil
	}
	if out, err := s.Search(context.Background(), p, "文", HybridMode, 1); err != identity.ErrUnavailable || out.Items != nil || strings.Contains(strings.Join(r.calls, ","), "verify") {
		t.Fatal("unbound vector accepted")
	}
}

func TestDI23SearchEmptyCompleteIndexAndModelFailure(t *testing.T) {
	s, r, m, p := searchFixture(t)
	r.index.Candidates = nil
	r.index.Snapshot.Sources = nil
	if out, err := s.Search(context.Background(), p, "文", VectorMode, 1); err != nil || out.Items == nil || len(out.Items) != 0 || len(m.calls) != 0 || strings.Join(r.calls, ",") != "admit,load,verify" {
		t.Fatal("empty complete index", err)
	}
	s, r, m, p = searchFixture(t)
	m.run = func(ctx context.Context, _ EmbeddingRequest) (EmbeddingBatch, error) {
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > 11*time.Second {
			t.Fatal("HTTP budget missing")
		}
		return EmbeddingBatch{}, context.DeadlineExceeded
	}
	if out, err := s.Search(context.Background(), p, "文", HybridMode, 1); err != identity.ErrTimeout || out.Items != nil || len(m.calls) != 1 || strings.Contains(strings.Join(r.calls, ","), "verify") {
		t.Fatal("timeout retried or became literal fallback")
	}
	for _, empty := range []bool{true, false} {
		service, repository, model, principal := searchFixture(t)
		if empty {
			repository.index.Candidates = nil
			repository.index.Snapshot.Sources = nil
		} else {
			model.run = func(context.Context, EmbeddingRequest) (EmbeddingBatch, error) {
				return EmbeddingBatch{}, context.DeadlineExceeded
			}
		}
		count := 0
		out, e := service.SearchObserved(context.Background(), principal, "私密查询内容", VectorMode, 1, func(value SearchObservation) {
			count++
			if value.Success != empty || value.Rank.Top1 != nil || value.SearchMS < 0 {
				t.Fatal("failure/empty observation", value)
			}
			if empty && value.Rank.Decision != "empty_index" || !empty && value.Rank.Decision != "not_ranked" {
				t.Fatal("diagnostic decision", value)
			}
		})
		if count != 1 || empty && (e != nil || out.Items == nil || len(model.calls) != 0) || !empty && (e != identity.ErrTimeout || out.Items != nil || len(model.calls) != 1) {
			t.Fatal("observation changed empty/failure behavior", e)
		}
	}
}

func TestDI23StoredProfileIdentityIsExactlyFrozen(t *testing.T) {
	if !ValidProfileIdentity(ProfileIdentity()) {
		t.Fatal("embedded profile differs from frozen hash")
	}
	for _, bad := range []string{`{}`, strings.Replace(string(ProfileIdentity()), `"dimensions":4096`, `"dimensions":4095`, 1), strings.Replace(string(ProfileIdentity()), `"dimensions":4096`, `"dimensions":4096,"dimensions":4096`, 1), strings.Replace(string(ProfileIdentity()), `"query_vector_cache":false`, `"query_vector_cache":true`, 1)} {
		if ValidProfileIdentity([]byte(bad)) {
			t.Fatal("changed/ambiguous profile accepted")
		}
	}
}
