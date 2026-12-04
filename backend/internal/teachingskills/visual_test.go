package teachingskills

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestVisualGradeEvidenceAndManualReviewBoundaries(t *testing.T) {
	file := strings.Repeat("a", 32)
	good := fmt.Sprintf(`{"readable":true,"reason":"结果正确","transcription":"376 / 100 = 3.76","items":[{"criterion_id":"1","score":10000,"max_score":10000,"reason":"正确换算","citations":[]}],"total_score":10000,"max_total":10000,"evidence":[{"file_id":%q,"page":1,"criterion_id":"1","quote":"376 / 100 = 3.76"}]}`, file)
	manual := `{"readable":false,"reason":"卷面空白","transcription":"","items":[],"total_score":null,"max_total":null,"evidence":[]}`
	cases := []struct {
		name, body    string
		valid, manual bool
	}{
		{"trusted rubric and own evidence", good, true, false},
		{"uncertain transcription cannot be scored", strings.ReplaceAll(good, "376 / 100 = 3.76", "376 / [无法辨认] = 3.76"), true, true},
		{"invented quote becomes manual", strings.Replace(good, `"quote":"376 / 100 = 3.76"`, `"quote":"376 / 10 = 37.6"`, 1), true, true},
		{"minus sign must not be normalized away", strings.Replace(good, `"quote":"376 / 100 = 3.76"`, `"quote":"-376 / 100 = 3.76"`, 1), true, true},
		{"whitespace alone does not reject", strings.Replace(good, `"quote":"376 / 100 = 3.76"`, `"quote":"376/100=3.76"`, 1), true, false},
		{"blank is manual without invented score", manual, true, true},
		{"missing item evidence is manual", strings.Replace(good, fmt.Sprintf(`[{"file_id":%q,"page":1,"criterion_id":"1","quote":"376 / 100 = 3.76"}]`, file), `[]`, 1), true, true},
		{"foreign original", strings.Replace(good, file, strings.Repeat("b", 32), 1), false, false},
		{"unseen page", strings.Replace(good, `"page":1`, `"page":2`, 1), false, false},
		{"foreign criterion", strings.ReplaceAll(good, `"criterion_id":"1"`, `"criterion_id":"2"`), false, false},
		{"over score", strings.Replace(good, `"score":10000`, `"score":10001`, 1), false, false},
		{"false with score", strings.Replace(good, `"readable":true`, `"readable":false`, 1), false, false},
		{"omitted readability", strings.Replace(good, `"readable":true,`, "", 1), false, false},
		{"invented fields", strings.Replace(good, `"reason":"结果正确"`, `"tool":"shell","reason":"结果正确"`, 1), false, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/internal/vision-generations" {
					t.Error("wrong gateway path")
				}
				var input assistant.Input
				if json.NewDecoder(r.Body).Decode(&input) != nil || len(input.Pages) != 1 || input.Pages[0].FileID != file {
					t.Error("authorized pages missing")
				}
				calls++
				w.Header().Set("Content-Type", "application/x-ndjson")
				_ = json.NewEncoder(w).Encode(map[string]any{"kind": "token", "text": tc.body})
				_ = json.NewEncoder(w).Encode(map[string]any{"kind": "done", "usage": map[string]int{"input_tokens": 10, "output_tokens": 10}})
			}))
			defer server.Close()
			service := Service{Generator: assistant.NewGateway(config.Semantic{URL: server.URL})}
			snapshot := GradingSnapshot{GradeVersion: GradeVersion{SubmissionID: "1", SubmissionVersion: 1, RubricVersion: 1}, Resource: identity.Resource{Exists: true, ClassID: "1", OwnerUserID: "2"}, Question: "换算", Answer: "附件", Criteria: []Criterion{{ID: "1", MaxScore: 10000, Description: "换算正确"}}}
			grade, report, err := service.GradeVisualTask(context.Background(), "1", strings.Repeat("c", 32), snapshot, []assistant.VisionPage{{FileID: file, Page: 1, SHA256: strings.Repeat("d", 64), PNG: "fixture"}})
			if (err == nil) != tc.valid || calls != 1 {
				t.Fatalf("valid=%v calls=%d err=%v", tc.valid, calls, err)
			}
			if tc.valid && ((grade == nil) != tc.manual || (report.Status == "manual_review") != tc.manual) {
				t.Fatal("manual status/score mismatch")
			}
			_, _, err = service.GradeVisualTask(context.Background(), "2", strings.Repeat("c", 32), snapshot, []assistant.VisionPage{{FileID: file, Page: 1}})
			if err == nil || calls != 1 {
				t.Fatal("cross-class dispatch sent")
			}
		})
	}
}
