package assignmentgrading

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
)

func TestRouteCoverageMatrix(t *testing.T) {
	ctx := context.Background()
	for _, test := range []struct {
		name, media, text, want string
		textOnly                bool
		pageError               bool
		pages                   int
	}{
		{"plain", "text/plain", "1+1=2", "ocr", false, false, 0},
		{"image", "image/png", "1+1=2", "vision", false, false, 1},
		{"text pdf", "application/pdf", "1+1=2", "ocr", true, false, 2},
		{"scanned pdf", "application/pdf", "", "vision", false, false, 2},
		{"failed pages", "application/pdf", "partial", "manual", true, true, 0},
		{"missing pages", "application/pdf", "partial", "manual", true, false, 0},
		{"too many", "application/pdf", "1+1=2", "manual", true, false, 13},
		{"empty text", "text/plain", "", "manual", true, false, 0},
		{"declared missing answer", "application/pdf", "答案页缺失，仅有封面。", "manual", true, false, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			render := func(_ context.Context, id string, _ []byte) ([]assistant.VisionPage, error) {
				if test.pageError {
					return nil, errors.New("fixture")
				}
				out := []assistant.VisionPage{}
				for i := 0; i < test.pages; i++ {
					out = append(out, assistant.VisionPage{FileID: id, Page: i + 1, Geometry: &assistant.PageGeometry{TextOnly: test.textOnly}})
				}
				return out, nil
			}
			got := RecommendRoute(ctx, "", []assignments.File{{ID: "file", MediaType: test.media, Text: test.text}}, render)
			if got.Mode != test.want {
				t.Fatalf("%s: %+v", test.want, got)
			}
		})
	}
	img := image.NewRGBA(image.Rect(0, 0, 60, 60))
	for y := 0; y < 60; y++ {
		for x := 0; x < 60; x++ {
			img.Set(x, y, color.White)
		}
	}
	encode := func() string {
		var b bytes.Buffer
		png.Encode(&b, img)
		return base64.StdEncoding.EncodeToString(b.Bytes())
	}
	if !blankPage(encode()) {
		t.Fatal("blank not detected")
	}
	img.Set(37, 29, color.Black)
	if blankPage(encode()) {
		t.Fatal("sparse writing lost")
	}
	if got := RecommendRoute(ctx, "", nil, nil); got.Mode != "manual" {
		t.Fatal("empty fake score route")
	}
}
func TestAutomaticRouteEvidenceCannotBeBypassed(t *testing.T) {
	sha := strings.Repeat("a", 64)
	good := QualityApproval{Approved: true, Code: sha, Model: sha, Corpus: sha, Report: sha, Policy: RoutePolicy, Samples: 40, Readable: 32, Suggestions: 32, UnreadableCorrect: 8, MAE: 1, WithinFive: 32, F1: 1, Actionable: 32, RepeatSamples: 10, RepeatRange: 0, RepeatConsistent: 10, EvidenceGain: .1, NoRegression: true, P95MS: 1000, MaxMS: 2000}
	if !ValidQualityApproval(good, sha, sha) {
		t.Fatal("valid evidence rejected")
	}
	for _, mutate := range []func(*QualityApproval){func(q *QualityApproval) { q.Approved = false }, func(q *QualityApproval) { q.Code = "stale" }, func(q *QualityApproval) { q.Model = "stale" }, func(q *QualityApproval) { q.Policy = "stale" }, func(q *QualityApproval) { q.Samples = 39 }, func(q *QualityApproval) { q.MajorErrors = 1 }, func(q *QualityApproval) { q.UnreadableCorrect = 7 }, func(q *QualityApproval) { q.Suggestions = 28 }, func(q *QualityApproval) { q.MAE = 5.1 }, func(q *QualityApproval) { q.P95MS = 30001 }, func(q *QualityApproval) { q.MaxMS = 60001 }, func(q *QualityApproval) { q.RepeatRange = 6 }, func(q *QualityApproval) { q.EvidenceGain = 0 }, func(q *QualityApproval) { q.Fabrications = 1 }} {
		q := good
		mutate(&q)
		if ValidQualityApproval(q, sha, sha) {
			t.Fatalf("invalid approval: %+v", q)
		}
	}
	t.Setenv("VISUAL_GRADING_AUTO_APPROVED", "true")
	if AutoApproved(sha) {
		t.Fatal("environment bypassed pending evidence")
	}
	if len(RouteCodeDigest()) != 64 {
		t.Fatal("code binding absent")
	}
}
