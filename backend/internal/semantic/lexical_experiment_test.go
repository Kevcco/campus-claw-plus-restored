package semantic

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

// AQ-01: free candidate comparison must not mutate the frozen live ranker.
func TestLexicalExperimentNaturalQuestionAndNoMatch(t *testing.T) {
	c, q := experimentFixture()
	before, err := Rank(context.Background(), "种子的发芽", HybridMode, 5, c, q)
	if err != nil {
		t.Fatal(err)
	}
	literal, err := ExperimentLexical(context.Background(), "种子的发芽", "literal", 5, c)
	if err != nil || len(literal) != 0 {
		t.Fatal(literal, err)
	}
	words, err := ExperimentLexical(context.Background(), "种子的发芽", "bm25", 5, c)
	if err != nil || len(words) == 0 || words[0] != 2 {
		t.Fatal(words, err)
	}
	none, err := ExperimentLexical(context.Background(), "qzxv", "bm25", 5, c)
	if err != nil || len(none) != 0 {
		t.Fatal(none, err)
	}
	after, err := Rank(context.Background(), "种子的发芽", HybridMode, 5, c, q)
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatal("production rank changed")
	}
}

func TestLexicalExperimentRejectsMalformedOrCancelledInputs(t *testing.T) {
	c, _ := experimentFixture()
	for _, variant := range []string{"literal", "bm25"} {
		for _, q := range []string{"", " padded", "bad\nquery", string([]byte{255})} {
			if _, err := ExperimentLexical(context.Background(), q, variant, 5, c); !errors.Is(err, ErrInvalidQuery) {
				t.Fatal("invalid query accepted", err)
			}
		}
		bad := append([]Candidate(nil), c...)
		bad[1].Key = bad[0].Key
		if _, err := ExperimentLexical(context.Background(), "种子", variant, 5, bad); !errors.Is(err, ErrInvalidSource) {
			t.Fatal("duplicate source accepted", err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := ExperimentLexical(ctx, "种子", variant, 5, nil); !errors.Is(err, context.Canceled) {
			t.Fatal("cancelled empty input accepted", err)
		}
	}
	if _, err := ExperimentLexical(context.Background(), "种子", "typo", 5, c); !errors.Is(err, ErrInvalidQuery) {
		t.Fatal(err)
	}
	if _, err := ExperimentLexical(context.Background(), "种子", "bm25", 11, c); !errors.Is(err, ErrInvalidQuery) {
		t.Fatal(err)
	}
}
