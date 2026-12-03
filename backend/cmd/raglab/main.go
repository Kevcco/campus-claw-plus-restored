// raglab evaluates local authorized vectors with the actual ranking kernel.
// It has no network/database/model client and is not included in server images.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"io"
	"os"
	"time"
)

type vector struct {
	Bytes []byte `json:"f32le_base64"`
	SHA   string `json:"sha256"`
}
type source struct {
	ID     string `json:"id"`
	Quote  string `json:"quote"`
	Vector vector `json:"vector"`
}
type query struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	Vector vector `json:"vector"`
}
type input struct {
	Variant string   `json:"variant"`
	Sources []source `json:"sources"`
	Queries []query  `json:"queries"`
}

func decode(v vector) (semantic.Vector, error) {
	b, err := hex.DecodeString(v.SHA)
	if err != nil || len(b) != 32 {
		return nil, fmt.Errorf("digest")
	}
	var h [32]byte
	copy(h[:], b)
	return semantic.DecodeVector(v.Bytes, h)
}
func run() error {
	var in input
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, 32<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&in); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fmt.Errorf("trailing input")
	}
	if len(in.Sources) == 0 || len(in.Sources) > 1000 || len(in.Queries) > 100 {
		return fmt.Errorf("input bounds")
	}
	candidates := make([]semantic.Candidate, len(in.Sources))
	seen := map[string]bool{}
	for i, s := range in.Sources {
		if s.ID == "" || seen[s.ID] {
			return fmt.Errorf("source IDs")
		}
		seen[s.ID] = true
		v, err := decode(s.Vector)
		if err != nil {
			return err
		}
		key := sha256.Sum256([]byte(s.ID))
		candidates[i] = semantic.Candidate{Key: hex.EncodeToString(key[:]), Quote: s.Quote, Vector: v}
	}
	rows := []map[string]any{}
	seen = map[string]bool{}
	for _, q := range in.Queries {
		if q.ID == "" || seen[q.ID] {
			return fmt.Errorf("query IDs")
		}
		seen[q.ID] = true
		v, err := decode(q.Vector)
		if err != nil {
			return err
		}
		start := time.Now()
		hits, err := semantic.ExperimentRank(context.Background(), q.Text, in.Variant, 10, candidates, v)
		if err != nil {
			return err
		}
		ids := []string{}
		for _, i := range hits {
			ids = append(ids, in.Sources[i].ID)
		}
		rows = append(rows, map[string]any{"id": q.ID, "hits": ids, "rank_ms": float64(time.Since(start).Microseconds()) / 1000})
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"variant": in.Variant, "rows": rows, "scope": "offline actual Go kernel; not public HTTP performance"})
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Invalid offline ranking input; no partial result accepted")
		os.Exit(1)
	}
}
