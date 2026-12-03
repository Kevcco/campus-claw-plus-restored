package gradereview

import "github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"

type ReliabilityWarning struct {
	Code        string  `json:"code"`
	CriterionID *string `json:"criterion_id"`
	Message     string  `json:"message"`
}
type ReliabilityItem struct {
	CriterionID    string `json:"criterion_id"`
	AIScore        int    `json:"ai_score"`
	PublishedScore *int   `json:"published_score"`
	MaxScore       int    `json:"max_score"`
}
type Reliability struct {
	SubmissionID       string               `json:"submission_id"`
	SubmissionVersion  uint64               `json:"submission_version"`
	PublicationVersion uint64               `json:"publication_version"`
	AIAvailable        bool                 `json:"ai_available"`
	Warnings           []ReliabilityWarning `json:"warnings"`
	Items              []ReliabilityItem    `json:"items"`
}

// Derived from persisted records; never changes a suggestion or a publication.
func ReviewReliability(view View, visual *teachingskills.VisualReport) Reliability {
	out := Reliability{SubmissionID: view.SubmissionID, SubmissionVersion: 1, AIAvailable: view.Suggestion != nil, Warnings: []ReliabilityWarning{}, Items: []ReliabilityItem{}}
	published := map[string]int{}
	if view.Published != nil {
		out.PublicationVersion = view.Published.Review.Version
		for _, item := range view.Published.Review.Items {
			published[item.CriterionID] = item.Score
		}
	}
	if visual != nil && visual.Status == "manual_review" {
		out.Warnings = append(out.Warnings, ReliabilityWarning{Code: "unreadable", Message: "原卷未获得完整可用的批改建议，请结合原件人工批阅。"})
	}
	if view.Suggestion == nil {
		return out
	}
	out.SubmissionVersion = view.Suggestion.SubmissionVersion
	for _, item := range view.Suggestion.Items {
		row := ReliabilityItem{CriterionID: item.CriterionID, AIScore: item.Score, MaxScore: item.MaxScore}
		if score, ok := published[item.CriterionID]; ok {
			row.PublishedScore = &score
		}
		out.Items = append(out.Items, row)
		id := item.CriterionID
		if item.Score == 0 {
			out.Warnings = append(out.Warnings, ReliabilityWarning{Code: "zero_score", CriterionID: &id, Message: "此项建议为零分，请核对原作答是否被误读或遗漏；零分提示不代表评分已被证实错误。"})
		}
		if item.Score == item.MaxScore {
			out.Warnings = append(out.Warnings, ReliabilityWarning{Code: "full_score", CriterionID: &id, Message: "此项建议为满分，请核对公式、单位和评分条件后决定是否采用。"})
		}
		if visual != nil {
			found := false
			for _, evidence := range visual.Evidence {
				if evidence.CriterionID == id {
					found = true
				}
			}
			if !found {
				out.Warnings = append(out.Warnings, ReliabilityWarning{Code: "missing_evidence", CriterionID: &id, Message: "此项缺少可定位的原卷引用，请查看原件。"})
			}
		}
	}
	return out
}
