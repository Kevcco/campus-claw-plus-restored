package semantic

import (
	"context"
	"errors"
)

const QueryInstruction = "Instruct: Given a course question, retrieve passages from the course materials that directly support its answer.\nQuery:"

var (
	ErrEmbeddingInput       = errors.New("invalid embedding input")
	ErrEmbeddingUnavailable = errors.New("semantic model unavailable")
)

type EmbeddingRequest struct {
	AttemptID string   `json:"attempt_id"`
	ProfileID string   `json:"profile_id"`
	Purpose   string   `json:"purpose"`
	Inputs    []string `json:"inputs"`
}

type EmbeddingArtifact struct {
	Bytes  []byte
	Digest [32]byte
	Vector Vector
}

type EmbeddingUsage struct {
	PromptTokens    int64
	ProviderCostUSD string
	BudgetUnits     int64
}

type EmbeddingBatch struct {
	AttemptID string
	Artifacts []EmbeddingArtifact
	Usage     EmbeddingUsage
}

// Embeddings is called only after authorization and a durable attempt intent.
// Callers must not retry unknown dispatches or hold SQL transactions across it.
type Embeddings interface {
	Embed(context.Context, EmbeddingRequest) (EmbeddingBatch, error)
}
