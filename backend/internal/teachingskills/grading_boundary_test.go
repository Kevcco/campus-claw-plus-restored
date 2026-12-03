package teachingskills

import (
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestGradingContextExactBoundaryAndEscaping(t *testing.T) {
	c := []Criterion{{ID: "1", MaxScore: 100, Description: "Explain"}}
	overhead := utf8.RuneCountInString(gradingSource("Question", "", c))
	answer := strings.Repeat("中", assistant.ContextLimit-overhead)
	if GradingContextTooLarge("Question", answer, c) || !GradingContextTooLarge("Question", answer+"中", c) {
		t.Fatal("context limit is not exact")
	}
	if !GradingContextTooLarge("Question", strings.Repeat("<", 4000), c) {
		t.Fatal("JSON escaping omitted from admission")
	}
	if GradingContextTooLarge("Question", "normal answer", c) {
		t.Fatal("ordinary answer refused")
	}
}
