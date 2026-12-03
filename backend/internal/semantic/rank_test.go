package semantic

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"reflect"
	"testing"
)

func basis(index int) Vector { v := make(Vector, Dimensions); v[index] = 1; return v }
func candidates() []Candidate {
	result := make([]Candidate, 12)
	for i := range result {
		result[i] = Candidate{fmt.Sprintf("%064x", i+1), "other", basis(i)}
	}
	return result
}

func TestDI20VectorAndHybridUseFrozenOrderAndRRF(t *testing.T) {
	c := candidates()
	c[2].Quote = "literal"
	c[0].Quote = "literal also"
	for _, mode := range []Mode{VectorMode, HybridMode} {
		got, err := Rank(context.Background(), "literal", mode, 3, c, basis(0))
		want := []int{0, 1, 2}
		if mode == HybridMode {
			want = []int{0, 2, 1}
		}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("mode=%s got=%v err=%v want=%v", mode, got, err, want)
		}
		var observed RankObservation
		again, e := rank(context.Background(), "literal", mode, 3, c, basis(0), &observed)
		if e != nil || !reflect.DeepEqual(again, want) || observed.Decision != "eligible" || observed.CandidateCount != 12 || observed.LiteralCount != 2 || observed.SelectedCount != 3 || observed.Top1 == nil || *observed.Top1 != 1 {
			t.Fatal("observation changed frozen ranking", e, observed)
		}
	}
}

func TestDI21NoAnswerGapAndExplicitLiteralEvidence(t *testing.T) {
	c := candidates()
	for i := range c {
		c[i].Vector = basis(0)
	}
	c[4].Quote = "Exact😀"
	got, err := Rank(context.Background(), "Exact😀", VectorMode, 10, c, basis(0))
	if err != nil || len(got) != 0 {
		t.Fatalf("undiscriminated vectors: %v %v", got, err)
	}
	got, err = Rank(context.Background(), "Exact😀", HybridMode, 10, c, basis(0))
	if err != nil || !reflect.DeepEqual(got, []int{4}) {
		t.Fatalf("literal evidence: %v %v", got, err)
	}
	got, err = Rank(context.Background(), "exact😀", HybridMode, 10, c, basis(0))
	if err != nil || len(got) != 0 {
		t.Fatalf("case must remain literal: %v %v", got, err)
	}
	var observation RankObservation
	if indices, e := rank(context.Background(), "Exact😀", VectorMode, 10, c, basis(0), &observation); e != nil || len(indices) != 0 || observation.Decision != "below_gap" || observation.Gap == nil || *observation.Gap != 0 {
		t.Fatal("gap diagnostic", e, observation)
	}
	if indices, e := rank(context.Background(), "missing", VectorMode, 10, candidates()[:1], basis(1), &observation); e != nil || len(indices) != 0 || observation.Decision != "below_cosine" || observation.Top1 == nil || *observation.Top1 != 0 {
		t.Fatal("cosine diagnostic", e, observation)
	}
}

func TestDI23CorruptVectorsCannotBecomeLiteralFallback(t *testing.T) {
	for _, corrupt := range []Vector{nil, make(Vector, Dimensions), basis(0)[:Dimensions-1]} {
		c := candidates()
		c[0].Quote = "literal"
		c[11].Vector = corrupt
		if _, err := Rank(context.Background(), "literal", HybridMode, 10, c, basis(0)); !errors.Is(err, ErrInvalidVector) {
			t.Fatalf("corrupt index accepted: %v", err)
		}
		if _, err := Rank(context.Background(), "literal", HybridMode, 10, candidates(), corrupt); !errors.Is(err, ErrInvalidVector) {
			t.Fatalf("corrupt query accepted: %v", err)
		}
	}
}

func TestDI22DecodeChecksExactBytesDigestFiniteUnitAndLittleEndian(t *testing.T) {
	raw := make([]byte, VectorBytes)
	binary.LittleEndian.PutUint32(raw[8:], math.Float32bits(1))
	v, err := DecodeVector(raw, sha256.Sum256(raw))
	if err != nil || v[2] != 1 {
		t.Fatalf("little-endian decode: %v", err)
	}
	if _, err := DecodeVector(raw, [32]byte{}); !errors.Is(err, ErrInvalidVector) {
		t.Fatal("digest corruption accepted")
	}
	for _, value := range []float32{0, 2, float32(math.NaN()), float32(math.Inf(1))} {
		binary.LittleEndian.PutUint32(raw[8:], math.Float32bits(value))
		if _, err := DecodeVector(raw, sha256.Sum256(raw)); !errors.Is(err, ErrInvalidVector) {
			t.Fatal("non-unit/nonfinite vector accepted")
		}
	}
	if _, err := DecodeVector(raw[:VectorBytes-1], sha256.Sum256(raw[:VectorBytes-1])); !errors.Is(err, ErrInvalidVector) {
		t.Fatal("short vector accepted")
	}
}

func TestDI20SmallAndEmptySourceSets(t *testing.T) {
	got, err := Rank(context.Background(), "question", VectorMode, 10, candidates()[:1], basis(0))
	if err != nil || !reflect.DeepEqual(got, []int{0}) {
		t.Fatalf("one-source corpus: %v %v", got, err)
	}
	got, err = Rank(context.Background(), "question", VectorMode, 10, nil, nil)
	if err != nil || got == nil || len(got) != 0 {
		t.Fatalf("complete empty corpus: %v %v", got, err)
	}
	var observation RankObservation
	if indices, e := rank(context.Background(), "question", VectorMode, 10, nil, nil, &observation); e != nil || indices == nil || observation.Decision != "empty_index" || observation.Top1 != nil {
		t.Fatal("empty diagnostic", e, observation)
	}
}

func TestDI22DuplicateAndMalformedSourceKeysFail(t *testing.T) {
	for _, key := range []string{"", "../../untrusted", fmt.Sprintf("%064x", 1)} {
		c := candidates()
		c[11].Key = key
		if _, err := Rank(context.Background(), "question", VectorMode, 10, c, basis(0)); !errors.Is(err, ErrInvalidSource) {
			t.Fatalf("untrusted key accepted: %v", err)
		}
	}
}

func TestDI24CancellationAndInvalidQueries(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Rank(ctx, "question", HybridMode, 10, candidates(), basis(0)); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation lost: %v", err)
	}
	for _, q := range []string{"", " whitespace", "bad\nquery", string([]byte{0xff})} {
		if _, err := Rank(context.Background(), q, HybridMode, 10, candidates(), basis(0)); !errors.Is(err, ErrInvalidQuery) {
			t.Fatalf("invalid query accepted: %v", err)
		}
	}
	for _, mode := range []Mode{"keyword", "unknown"} {
		if _, err := Rank(context.Background(), "question", mode, 10, candidates(), basis(0)); !errors.Is(err, ErrInvalidQuery) {
			t.Fatal("implicit mode accepted")
		}
	}
}

func TestDI20CompensatedDotRetainsSmallTerms(t *testing.T) {
	a := Vector{1, 1, 1}
	b := Vector{1e20, 1, -1e20}
	if got := dot(a, b); got != 1 {
		t.Fatalf("compensated sum=%v", got)
	}
}
