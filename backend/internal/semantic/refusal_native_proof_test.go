//go:build semanticrefusalproof

package semantic

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

// This test tag reads only the explicitly mounted, hash-verified licensed
// development evidence. It never connects to a model, database or budget.
func TestNativeRefusalDevelopmentCompatibility(t *testing.T) {
	var proof struct {
		VectorSHA string `json:"vector_sha256"`
		Documents []struct {
			Key    string `json:"key"`
			Quote  string `json:"quote"`
			Offset int    `json:"offset"`
		} `json:"documents"`
		Questions []struct {
			Query  string `json:"query"`
			Offset int    `json:"offset"`
			Vector []int  `json:"vector"`
			Hybrid []int  `json:"hybrid"`
		} `json:"questions"`
	}
	reference, err := os.ReadFile("/input/reference.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(reference, &proof); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile("/input/vectors.f32")
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(raw)
	if hex.EncodeToString(digest[:]) != proof.VectorSHA || len(raw) != 358*VectorBytes || len(proof.Documents) != 338 || len(proof.Questions) != 20 {
		t.Fatal("Native development evidence differs")
	}
	candidates := make([]Candidate, len(proof.Documents))
	for i, d := range proof.Documents {
		if d.Offset < 0 || d.Offset+VectorBytes > len(raw) {
			t.Fatal("Document vector offset differs")
		}
		part := raw[d.Offset : d.Offset+VectorBytes]
		v, err := DecodeVector(part, sha256.Sum256(part))
		if err != nil {
			t.Fatal(err)
		}
		candidates[i] = Candidate{d.Key, d.Quote, v}
	}
	for i, q := range proof.Questions {
		if q.Offset < 0 || q.Offset+VectorBytes > len(raw) {
			t.Fatal("Query vector offset differs")
		}
		part := raw[q.Offset : q.Offset+VectorBytes]
		v, err := DecodeVector(part, sha256.Sum256(part))
		if err != nil {
			t.Fatal(err)
		}
		for _, mode := range []Mode{VectorMode, HybridMode} {
			want := q.Vector
			if mode == HybridMode {
				want = q.Hybrid
			}
			got, err := rankWithPolicy(context.Background(), q.Query, mode, 10, candidates, v, nil)
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("development row %d mode %s: got %v err %v want %v", i, mode, got, err, want)
			}
			var observation RankObservation
			observed, err := rankWithPolicy(context.Background(), q.Query, mode, 10, candidates, v, &observation)
			if err != nil || !reflect.DeepEqual(observed, want) || observation.CandidateCount != 338 || observation.SelectedCount != len(want) || observation.Top1 == nil {
				t.Fatalf("observed development row %d mode %s changed", i, mode)
			}
		}
	}
}
