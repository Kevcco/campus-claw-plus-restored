package gradereview

import (
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
	"testing"
)

func TestGRPublishedComparisonAndWarnings(t *testing.T) {
	view := View{SubmissionID: "1", Suggestion: &teachingskills.GradeResult{SubmissionVersion: 1, Items: []teachingskills.GradeItem{{CriterionID: "1", Score: 0, MaxScore: 100}, {CriterionID: "2", Score: 100, MaxScore: 100}}}, Published: &Publication{Review: Review{Version: 3, Items: []Item{{CriterionID: "1", Score: 75}, {CriterionID: "2", Score: 100}}}}}
	r := ReviewReliability(view, nil)
	if !r.AIAvailable || r.PublicationVersion != 3 || len(r.Warnings) != 2 || *r.Items[0].PublishedScore != 75 || r.Items[0].AIScore != 0 || view.Suggestion.Items[0].Score != 0 {
		t.Fatal(r)
	}
	view.Published = nil
	r = ReviewReliability(view, nil)
	if r.Items[0].PublishedScore != nil || r.PublicationVersion != 0 {
		t.Fatal("unpublished score fabricated")
	}
	view.Suggestion = nil
	r = ReviewReliability(view, &teachingskills.VisualReport{Status: "manual_review"})
	if r.AIAvailable || len(r.Items) != 0 || len(r.Warnings) != 1 {
		t.Fatal("unreadable result became zero score")
	}
}
