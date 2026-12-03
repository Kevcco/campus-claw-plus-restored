package assistant

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"math"
)

func CompatiblePersonalEmbedding(m PersonalModel) bool {
	return m.Endpoint == "https://openrouter.ai/api/v1" && m.Model == "qwen/qwen3-embedding-8b" && m.Dimensions == semantic.Dimensions
}

type PersonalEmbeddings struct {
	Gateway  *Gateway
	Platform semantic.Embeddings
}

func (m PersonalEmbeddings) Embed(ctx context.Context, in semantic.EmbeddingRequest) (semantic.EmbeddingBatch, error) {
	if m.Gateway.Personal == nil {
		return m.Platform.Embed(ctx, in)
	}
	config, owner, _, err := m.Gateway.resolveModel(ctx, "embedding")
	if err != nil {
		return semantic.EmbeddingBatch{}, ErrPersonalModel
	}
	if !config.Enabled {
		return m.Platform.Embed(ctx, in)
	}
	if in.ProfileID != semantic.ProfileID || !CompatiblePersonalEmbedding(config) {
		return semantic.EmbeddingBatch{}, ErrPersonalModel
	}
	reply, err := m.Gateway.PersonalCall(ctx, config, owner, in.AttemptID, "embedding-"+in.Purpose, map[string]any{"inputs": in.Inputs, "purpose": in.Purpose}, false)
	if err != nil || len(reply.Vectors) != len(in.Inputs) {
		return semantic.EmbeddingBatch{}, ErrPersonalModel
	}
	batch := semantic.EmbeddingBatch{AttemptID: in.AttemptID}
	for _, vector := range reply.Vectors {
		if len(vector) != semantic.Dimensions {
			return semantic.EmbeddingBatch{}, ErrPersonalModel
		}
		norm := 0.0
		for _, v := range vector {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return semantic.EmbeddingBatch{}, ErrPersonalModel
			}
			norm += v * v
		}
		if norm <= 0 || math.IsInf(norm, 0) {
			return semantic.EmbeddingBatch{}, ErrPersonalModel
		}
		norm = math.Sqrt(norm)
		raw := make([]byte, semantic.VectorBytes)
		for i, v := range vector {
			binary.LittleEndian.PutUint32(raw[i*4:], math.Float32bits(float32(v/norm)))
		}
		digest := sha256.Sum256(raw)
		decoded, e := semantic.DecodeVector(raw, digest)
		if e != nil {
			return semantic.EmbeddingBatch{}, e
		}
		batch.Artifacts = append(batch.Artifacts, semantic.EmbeddingArtifact{Bytes: raw, Digest: digest, Vector: decoded})
	}
	if reply.Usage != nil {
		batch.Usage.PromptTokens = int64(reply.Usage.Input)
	}
	// Personal pricing is not a platform charge; unknown provider price stays empty.
	return batch, nil
}
