package semantic

import (
	"encoding/json"
	"errors"

	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

var ErrIdempotencyConflict = errors.New("IDEMPOTENCY_CONFLICT")

type RebuildInput struct {
	Force      bool    `json:"force"`
	RetryJobID *string `json:"retry_job_id"`
}

func ValidRebuild(input RebuildInput) bool {
	return input.RetryJobID == nil || !input.Force && materials.ValidID(*input.RetryJobID)
}

func RebuildDigest(input RebuildInput) string {
	raw, err := canonicalJSON(map[string]any{"force": input.Force, "retry_job_id": input.RetryJobID, "profile_id": ProfileID})
	if err != nil {
		return ""
	}
	return hashText(string(raw))
}

type Accepted struct {
	JobID     string `json:"job_id"`
	Status    string `json:"status"`
	StatusURL string `json:"status_url"`
}

func AcceptedBytes(id string) ([]byte, error) {
	if !materials.ValidID(id) {
		return nil, ErrInvalidSource
	}
	return json.Marshal(Accepted{id, "accepted", "/api/v1/document-index?job_id=" + id})
}

func ValidAccepted(raw []byte, id string) bool {
	var value Accepted
	return materials.ValidID(id) && strictjson.Decode(raw, &value) == nil && value.JobID == id && value.Status == "accepted" && value.StatusURL == "/api/v1/document-index?job_id="+id
}

type Job struct {
	ID        string  `json:"job_id"`
	State     string  `json:"state"`
	Processed int     `json:"processed"`
	Total     *int    `json:"total"`
	Failure   *string `json:"failure_reason"`
	CanRetry  bool    `json:"can_retry"`
}

func ValidFailure(reason string) bool {
	switch reason {
	case "model_unavailable", "model_timeout", "budget_exhausted", "billing_unconfirmed", "index_changed", "source_invalid", "worker_interrupted", "internal_failure":
		return true
	}
	return false
}

func ValidJob(j Job) bool {
	if !materials.ValidID(j.ID) || j.Processed < 0 || j.Processed > 2147483647 || j.Total != nil && (*j.Total < j.Processed || *j.Total > 2147483647) {
		return false
	}
	switch j.State {
	case "queued", "running":
		return j.Failure == nil && !j.CanRetry
	case "succeeded":
		return j.Total != nil && *j.Total == j.Processed && j.Failure == nil && !j.CanRetry
	case "failed":
		return j.Failure != nil && ValidFailure(*j.Failure)
	}
	return false
}

type IndexStatus struct {
	State     string  `json:"state"`
	Version   *string `json:"index_version"`
	ProfileID string  `json:"profile_id"`
	Job       *Job    `json:"job"`
}
