package assistant

import (
	"reflect"
	"testing"
)

func TestARReferenceReview(t *testing.T) {
	evidence := &AnswerEvidence{SourceSHA: "source", Sources: []EvidenceSource{{Label: "资料1"}, {Label: "资料2", Unavailable: true}}}
	for _, tt := range []struct {
		name, answer                string
		cited, unknown, unavailable []string
		uncited                     bool
	}{
		{"normal", "条件[资料1]，旧记录[资料2]，错误[资料3]。再次[资料1]", []string{"资料1", "资料2", "资料3"}, []string{"资料3"}, []string{"资料2"}, false},
		{"code", "```text\n[资料9]\n```\n`[资料8]`\n~~~\n[资料7]\n~~~\n资料1《讲义》", []string{"资料1"}, []string{}, []string{}, false},
		{"uncited", "这只是未经标引的回答", []string{}, []string{}, []string{}, true},
		{"empty", "", []string{}, []string{}, []string{}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := ReviewEvidenceText(tt.answer, evidence)
			if !reflect.DeepEqual(r.Cited, tt.cited) || !reflect.DeepEqual(r.Unknown, tt.unknown) || !reflect.DeepEqual(r.Unavailable, tt.unavailable) || r.Uncited != tt.uncited || r.SemanticVerified || len(r.AnswerSHA) != 64 {
				t.Fatalf("unexpected review: %+v", r)
			}
		})
	}
	r := ReviewEvidenceText("历史[资料1]", nil)
	if r.SourceSHA != nil || len(r.Unknown) != 1 || r.SemanticVerified {
		t.Fatal(r)
	}
}
