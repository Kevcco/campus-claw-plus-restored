package gradereview

import (
	"crypto/sha256"
	"encoding/json"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

type Score struct {
	CriterionID string `json:"criterion_id"`
	Score       int    `json:"score"`
}

type ReviewInput struct {
	ExpectedVersion uint64  `json:"expected_version"`
	Items           []Score `json:"items"`
	Reason          string  `json:"reason"`
}

type Item struct {
	CriterionID string `json:"criterion_id"`
	Score       int    `json:"score"`
	MaxScore    int    `json:"max_score"`
	Description string `json:"description"`
}

type Review struct {
	Version  uint64 `json:"version"`
	Items    []Item `json:"items"`
	Reason   string `json:"reason"`
	Total    int    `json:"total_score"`
	MaxTotal int    `json:"max_total"`
}

type Publication struct {
	Review Review `json:"review"`
	Answer string `json:"original_answer"`
}

type View struct {
	SubmissionID string                      `json:"submission_id"`
	Version      uint64                      `json:"version,omitempty"`
	Standards    []teachingskills.Criterion  `json:"criteria,omitempty"`
	Suggestion   *teachingskills.GradeResult `json:"suggestion,omitempty"`
	Draft        *Review                     `json:"draft,omitempty"`
	Published    *Publication                `json:"published,omitempty"`
}

type CorrectionInput struct {
	ExpectedVersion uint64 `json:"expected_version"`
	Body            string `json:"body"`
}

type Correction struct {
	Version uint64 `json:"version"`
	Status  string `json:"status"`
	Body    string `json:"body"`
}

type CorrectionView struct {
	PublicationVersion uint64      `json:"publication_version"`
	Item               Item        `json:"item"`
	Feedback           string      `json:"feedback"`
	Answer             string      `json:"original_answer"`
	Correction         *Correction `json:"correction"`
}

func ParseReview(raw []byte) (ReviewInput, error) {
	var wire struct {
		ExpectedVersion uint64 `json:"expected_version"`
		Items           []struct {
			CriterionID string `json:"criterion_id"`
			Score       *int   `json:"score"`
		} `json:"items"`
		Reason string `json:"reason"`
	}
	if strictjson.Decode(raw, &wire) != nil || wire.ExpectedVersion < 1 || len(wire.Items) < 1 || len(wire.Items) > 8 ||
		!assignments.Text(wire.Reason, 2000) || strings.TrimSpace(wire.Reason) == "" {
		return ReviewInput{}, identity.ErrInvalid
	}
	out := ReviewInput{ExpectedVersion: wire.ExpectedVersion, Items: make([]Score, 0, len(wire.Items)), Reason: wire.Reason}
	for _, item := range wire.Items {
		if !assignments.ValidID(item.CriterionID) || item.Score == nil || *item.Score < 0 || *item.Score > 100000 {
			return ReviewInput{}, identity.ErrInvalid
		}
		out.Items = append(out.Items, Score{CriterionID: item.CriterionID, Score: *item.Score})
	}
	return out, nil
}

func BuildReview(in ReviewInput, criteria []teachingskills.Criterion, current uint64) (Review, error) {
	if current != in.ExpectedVersion || current == ^uint64(0) {
		return Review{}, identity.ErrConflict
	}
	if len(criteria) == 0 || len(in.Items) != len(criteria) || !assignments.Text(in.Reason, 2000) ||
		strings.TrimSpace(in.Reason) == "" {
		return Review{}, identity.ErrInvalid
	}
	scores := make(map[string]int, len(in.Items))
	for _, item := range in.Items {
		if _, exists := scores[item.CriterionID]; exists {
			return Review{}, identity.ErrInvalid
		}
		scores[item.CriterionID] = item.Score
	}
	out := Review{Version: current + 1, Reason: in.Reason, Items: make([]Item, 0, len(criteria))}
	for _, row := range criteria {
		score, exists := scores[row.ID]
		if !exists || score < 0 || score > row.MaxScore {
			return Review{}, identity.ErrInvalid
		}
		out.Items = append(out.Items, Item{CriterionID: row.ID, Score: score, MaxScore: row.MaxScore, Description: row.Description})
		out.Total += score
		out.MaxTotal += row.MaxScore
	}
	return out, nil
}

func ParseCorrection(raw []byte) (CorrectionInput, error) {
	var wire struct {
		ExpectedVersion *uint64 `json:"expected_version"`
		Body            string  `json:"body"`
	}
	if strictjson.Decode(raw, &wire) != nil || wire.ExpectedVersion == nil || !ValidCorrection(wire.Body) {
		return CorrectionInput{}, identity.ErrInvalid
	}
	return CorrectionInput{ExpectedVersion: *wire.ExpectedVersion, Body: wire.Body}, nil
}

func ValidCorrection(body string) bool {
	return assignments.Text(body, 4000) && strings.TrimSpace(body) != ""
}

func (in CorrectionInput) Digest() [32]byte {
	b, _ := json.Marshal(in)
	return sha256.Sum256(b)
}
