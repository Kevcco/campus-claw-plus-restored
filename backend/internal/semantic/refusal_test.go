package semantic

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
)

func TestExplicitNumberEvidenceNormalization(t *testing.T) {
	cases := []struct {
		text string
		want []string
	}{
		{"two percent, 0.02 and 2%", []string{"1/50"}},
		{"three-fifths, 3/5, 0.6, sixty percent", []string{"3/5"}},
		{"twenty-five and 25; twelve, twenty", []string{"25", "12", "20"}},
		{".5; half; one-half; 5e-1", []string{"1/2"}},
		{"half", []string{"1/2"}},
		{"value -2, n-1, item_3, ARM64", []string{"-2", "1"}},
		{"共20个，比例0.55", []string{"20", "11/20"}},
		{"1e1000000000", []string{"literal:1e1000000000"}},
		{"more than a thousand possibilities", nil},
	}
	for _, c := range cases {
		got := explicitNumbers(c.text)
		want := map[string]bool{}
		for _, v := range c.want {
			want[v] = true
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%q: got %v want %v", c.text, got, want)
		}
	}
	// Decimal constraints retain differences far below float64 precision.
	if reflect.DeepEqual(explicitNumbers("0.100000000000000001"), explicitNumbers("0.100000000000000002")) {
		t.Fatal("rounded distinct constraints")
	}
}

func TestRefusalPolicyKeepsBaseRanksButRejectsUnsupportedNumbers(t *testing.T) {
	c := candidates()
	c[0].Quote = "The trial used six-sided dice and a probability of 0.6."
	for _, mode := range []Mode{VectorMode, HybridMode} {
		for _, q := range []string{"Why use twenty-sided dice?", "What happens with probability 55 percent?"} {
			old, e := Rank(context.Background(), q, mode, 1, c, basis(0))
			if e != nil || len(old) == 0 {
				t.Fatal("base proof missing", old, e)
			}
			var observation RankObservation
			got, e := rankWithPolicy(context.Background(), q, mode, 1, c, basis(0), &observation)
			if e != nil || len(got) != 0 || observation.Decision != "unsupported_numbers" || observation.SelectedCount != 0 {
				t.Fatal("unsupported numeric constraint passed", got, e, observation)
			}
		}
	}
	// Evidence comes from the first ten vector passages even when topK is one.
	c[9].Quote = "A twenty-sided die has twenty sides."
	got, e := rankWithPolicy(context.Background(), "Why use twenty-sided dice?", VectorMode, 1, c, basis(0), nil)
	if e != nil || !reflect.DeepEqual(got, []int{0}) {
		t.Fatal("evidence count incorrectly follows topK", got, e)
	}
	c[9].Quote = "unrelated"
	c[10].Quote = "A twenty-sided die."
	got, e = rankWithPolicy(context.Background(), "Why use twenty-sided dice?", VectorMode, 1, c, basis(0), nil)
	if e != nil || len(got) != 0 {
		t.Fatal("eleventh passage bypassed frozen top ten", got, e)
	}
	// A verbatim full-query literal is retained by hybrid independently of vectors.
	c[11].Quote = "Verbatim: Why use twenty-sided dice?"
	got, e = rankWithPolicy(context.Background(), "Why use twenty-sided dice?", HybridMode, 1, c, basis(0), nil)
	if e != nil || !reflect.DeepEqual(got, []int{11}) {
		t.Fatal("literal hybrid branch changed", got, e)
	}
	c[11].Vector = nil
	if _, e = rankWithPolicy(context.Background(), "Why use twenty-sided dice?", HybridMode, 1, c, basis(0), nil); !errors.Is(e, ErrInvalidVector) {
		t.Fatal("corrupt vector became empty/literal success", e)
	}
}

func TestRefusalPolicyManifestInvalidatesOldHeadWithoutChangingArtifacts(t *testing.T) {
	source := parsedFixture(t, "1", "1")
	s, e := NewSnapshot("1", 1, []Source{source})
	if e != nil {
		t.Fatal(e)
	}
	var manifest map[string]any
	if json.Unmarshal(s.Manifest, &manifest) != nil || manifest["retrieval_policy_id"] != RetrievalPolicyID {
		t.Fatal("policy missing from manifest")
	}
	delete(manifest, "retrieval_policy_id")
	old, e := canonicalJSON(manifest)
	if e != nil || hashText(string(old)) == s.Digest {
		t.Fatal("old and new head digests collided")
	}
	oldSource := parsedFixture(t, "1", "1")
	if source.Key != oldSource.Key || source.InputDigest != oldSource.InputDigest || source.Input() != oldSource.Input() {
		t.Fatal("policy changed embedding input/identity")
	}
	manifest["retrieval_policy_id"] = "another-policy"
	other, _ := canonicalJSON(manifest)
	if hashText(string(other)) == s.Digest {
		t.Fatal("different policy shared a head")
	}
}
