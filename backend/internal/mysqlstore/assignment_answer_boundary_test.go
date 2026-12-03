package mysqlstore

import (
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"strings"
	"testing"
)

func TestAttachmentCompositionKeepsCaptionAndAllReadableText(t *testing.T) {
	for _, tc := range []struct {
		name, input string
		files       []assignments.File
		manual      bool
	}{
		{"long document with caption", "补充说明必须保留", []assignments.File{{Name: "long.txt", Text: strings.Repeat("a", 20001)}}, true},
		{"long document only", "", []assignments.File{{Name: "long.txt", Text: strings.Repeat("a", 20001)}}, true},
		{"empty image", "", []assignments.File{{Name: "empty.png"}}, true},
		{"mixed", "原说明", []assignments.File{{Name: "good.txt", Text: "readable"}, {Name: "empty.png"}}, false},
		{"already included", "【good.txt】\nreadable", []assignments.File{{Name: "good.txt", Text: "readable"}}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out, manual := composeAssignmentFileAnswer(tc.input, tc.files)
			if manual != tc.manual {
				t.Fatal("wrong disposition")
			}
			if tc.input != "" && !strings.Contains(out, tc.input) {
				t.Fatal("student caption lost")
			}
			if !manual {
				again, m := composeAssignmentFileAnswer(out, tc.files)
				if again != out || m {
					t.Fatal("bound receipt reclassification changed answer")
				}
			}
		})
	}
}
