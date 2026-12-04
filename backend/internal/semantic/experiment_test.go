package semantic

import (
	"context"
	"crypto/sha256"
	"fmt"
	"reflect"
	"testing"
)

func experimentFixture() ([]Candidate, Vector) {
	q := make(Vector, Dimensions)
	q[0] = 1
	c := make([]Candidate, 24)
	for i := range c {
		v := make(Vector, Dimensions)
		v[1] = 1
		if i < 3 {
			v[0] = 1
			v[1] = 0
		}
		h := sha256.Sum256([]byte(fmt.Sprint(i)))
		c[i] = Candidate{Key: fmt.Sprintf("%x", h), Quote: "无关的课堂记录", Vector: v}
	}
	c[0].Quote = "课堂介绍种植方法"
	c[1].Quote = "种植记录中发芽需要水分和合适温度"
	c[2].Quote = "实验记录中种子发芽的温度"
	return c, q
}
func TestExperimentBaselineIsOriginalPolicy(t *testing.T) {
	c, q := experimentFixture()
	for _, v := range []string{"baseline", "structure"} {
		want, e := rankWithPolicy(context.Background(), "种子发芽", HybridMode, 10, c, q, nil)
		got, err := ExperimentRank(context.Background(), "种子发芽", v, 10, c, q)
		if e != nil || err != nil || !reflect.DeepEqual(want, got) {
			t.Fatal("baseline policy changed")
		}
	}
}
func TestExperimentBigramsAndBM25(t *testing.T) {
	terms := experimentTerms("种子发芽 API v2")
	if terms["种子"] != 1 || terms["子发"] != 1 || terms["发芽"] != 1 || terms["api"] != 1 || terms["v2"] != 1 {
		t.Fatal(terms)
	}
	c, _ := experimentFixture()
	rows := bm25("种子发芽", c)
	sortScores(rows)
	if len(rows) == 0 || rows[0].index != 2 {
		t.Fatal(rows)
	}
}
func TestExperimentRefusalAndCorruptionRemainBlocking(t *testing.T) {
	c, q := experimentFixture()
	for _, v := range []string{"bm25", "rerank"} {
		none := make(Vector, Dimensions)
		none[2] = 1
		got, err := ExperimentRank(context.Background(), "种子的发芽", v, 10, c, none)
		if err != nil || len(got) != 0 {
			t.Fatal("BM25 bypassed semantic refusal")
		}
		bad := append([]Candidate(nil), c...)
		bad[0].Vector = nil
		if _, err := ExperimentRank(context.Background(), "种子发芽", v, 10, bad, q); err == nil {
			t.Fatal("corrupt vector accepted")
		}
		if _, err := ExperimentRank(context.Background(), "种子发芽", v, 11, c, q); err == nil {
			t.Fatal("top limit bypassed")
		}
	}
}
func TestExperimentBoundedRerankAndDeterminism(t *testing.T) {
	c, q := experimentFixture()
	a, e := ExperimentRank(context.Background(), "种子发芽", "rerank", 10, c, q)
	b, f := ExperimentRank(context.Background(), "种子发芽", "rerank", 10, c, q)
	if e != nil || f != nil || len(a) > 10 || !reflect.DeepEqual(a, b) {
		t.Fatal(a, b, e, f)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := ExperimentRank(ctx, "种子发芽", "bm25", 10, c, q); err == nil {
		t.Fatal("cancellation ignored")
	}
	if _, err := ExperimentRank(context.Background(), "种子发芽", "other", 10, c, q); err == nil {
		t.Fatal("unknown variant accepted")
	}
}
