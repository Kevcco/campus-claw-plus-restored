package assistant

// MistakeSource identifies the exact feedback used to prepare a student's draft.
type MistakeSource struct {
	SubmissionID string `json:"submission_id"`
	Publication  uint64 `json:"publication_version"`
	CriterionID  string `json:"criterion_id"`
}
