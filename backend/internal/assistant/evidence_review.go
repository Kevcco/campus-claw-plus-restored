package assistant

import (
	"context"
	"crypto/sha256"
	"fmt"
	"regexp"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// These checks establish reference structure only, never semantic support.
type EvidenceReview struct {
	AnswerSHA        string   `json:"answer_sha256"`
	SourceSHA        *string  `json:"source_sha256"`
	Cited            []string `json:"cited_labels"`
	Unknown          []string `json:"unknown_labels"`
	Unavailable      []string `json:"unavailable_labels"`
	Uncited          bool     `json:"uncited"`
	SemanticVerified bool     `json:"semantic_verified"`
}

var evidenceMarker = regexp.MustCompile(`\[资料([1-9][0-9]{0,8})\]|资料([1-9][0-9]{0,8})《`)
var inlineEvidenceCode = regexp.MustCompile("`+[^`\n]*`+")

func ReviewEvidenceText(answer string, evidence *AnswerEvidence) EvidenceReview {
	out := EvidenceReview{AnswerSHA: fmt.Sprintf("%x", sha256.Sum256([]byte(answer))), Cited: []string{}, Unknown: []string{}, Unavailable: []string{}}
	known := map[string]bool{}
	if evidence != nil {
		out.SourceSHA = &evidence.SourceSHA
		for _, source := range evidence.Sources {
			known[source.Label] = source.Unavailable
		}
	}
	seen := map[string]bool{}
	fence := ""
	for _, line := range strings.Split(answer, "\n") {
		trimmed := strings.TrimSpace(line)
		if fence != "" {
			if strings.HasPrefix(trimmed, fence) {
				fence = ""
			}
			continue
		}
		if strings.HasPrefix(trimmed, "```") {
			fence = "```"
			continue
		}
		if strings.HasPrefix(trimmed, "~~~") {
			fence = "~~~"
			continue
		}
		for _, marker := range evidenceMarker.FindAllStringSubmatch(inlineEvidenceCode.ReplaceAllString(line, ""), -1) {
			n := marker[1]
			if n == "" {
				n = marker[2]
			}
			label := "资料" + n
			if seen[label] || len(out.Cited) >= 128 {
				continue
			}
			seen[label] = true
			out.Cited = append(out.Cited, label)
			unavailable, ok := known[label]
			if !ok {
				out.Unknown = append(out.Unknown, label)
			} else if unavailable {
				out.Unavailable = append(out.Unavailable, label)
			}
		}
	}
	out.Uncited = len(known) > 0 && len(out.Cited) == 0 && strings.TrimSpace(answer) != ""
	return out
}

func (s Store) EvidenceReview(ctx context.Context, p identity.Principal, conversation, turn string) (EvidenceReview, error) {
	row, err := s.Get(ctx, p, conversation, turn)
	if err != nil {
		return EvidenceReview{}, err
	}
	if row.Status == "generating" || row.Status == "starting" {
		return EvidenceReview{}, identity.ErrConflict
	}
	evidence, err := s.Evidence(ctx, p, conversation, turn)
	if err != nil {
		return EvidenceReview{}, err
	}
	return ReviewEvidenceText(row.Text, evidence), nil
}
