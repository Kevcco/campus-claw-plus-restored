// lexicallab compares authorized local text without any model, network or DB.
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
)

type entry struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}
type input struct {
	Variant string  `json:"variant"`
	Sources []entry `json:"sources"`
	Queries []entry `json:"queries"`
}

func run() error {
	var in input
	d := json.NewDecoder(io.LimitReader(os.Stdin, 8<<20))
	d.DisallowUnknownFields()
	if err := d.Decode(&in); err != nil {
		return err
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return fmt.Errorf("trailing input")
	}
	if len(in.Sources) > 1000 || len(in.Sources) == 0 || len(in.Queries) > 100 || len(in.Queries) == 0 {
		return fmt.Errorf("input bounds")
	}
	c := make([]semantic.Candidate, len(in.Sources))
	seen := map[string]bool{}
	for i, s := range in.Sources {
		if s.ID == "" || seen[s.ID] {
			return fmt.Errorf("source IDs")
		}
		seen[s.ID] = true
		h := sha256.Sum256([]byte(s.ID))
		c[i] = semantic.Candidate{Key: hex.EncodeToString(h[:]), Quote: s.Text}
	}
	rows := []map[string]any{}
	seen = map[string]bool{}
	for _, q := range in.Queries {
		if q.ID == "" || seen[q.ID] {
			return fmt.Errorf("query IDs")
		}
		seen[q.ID] = true
		hits, err := semantic.ExperimentLexical(context.Background(), q.Text, in.Variant, 5, c)
		if err != nil {
			return err
		}
		ids := []string{}
		for _, i := range hits {
			ids = append(ids, in.Sources[i].ID)
		}
		rows = append(rows, map[string]any{"id": q.ID, "hits": ids})
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"variant": in.Variant, "rows": rows, "scope": "offline lexical experiment; no production policy change or provider calls"})
}
func main() {
	if run() != nil {
		fmt.Fprintln(os.Stderr, "Invalid lexical experiment input; no partial output accepted")
		os.Exit(1)
	}
}
