package httpserver

import (
	"log/slog"
	"math"
	"net/http"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

func semanticFinite(value float64) any {
	if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
		return nil
	}
	return value
}

func semanticScore(value *float64, maximum float64) any {
	if value == nil || math.IsNaN(*value) || math.IsInf(*value, 0) || math.Abs(*value) > maximum {
		return nil
	}
	return *value
}

func logSemanticObservation(logger *slog.Logger, w http.ResponseWriter, mode semantic.Mode, observation semantic.SearchObservation) {
	label := "invalid"
	if mode == semantic.VectorMode || mode == semantic.HybridMode {
		label = string(mode)
	}
	decision := observation.Rank.Decision
	switch decision {
	case "empty_index", "below_cosine", "below_gap", "eligible", "unsupported_numbers":
	default:
		decision = "not_ranked"
	}
	status := http.StatusOK
	if recorded, ok := w.(*responseWriter); ok && recorded.status != 0 {
		status = recorded.status
	}
	outcome := "error"
	if observation.Success {
		outcome = "success"
	}
	logger.Info("semantic search evaluated", "module", "semantic", "request_id", w.Header().Get("X-Request-ID"),
		"method", "GET", "path", "/api/v1/document-search", "status", status,
		"duration_ms", semanticFinite(observation.SearchMS), "mode", label, "outcome", outcome, "decision", decision,
		"candidate_count", max(0, observation.Rank.CandidateCount), "literal_count", max(0, observation.Rank.LiteralCount), "selected_count", max(0, observation.Rank.SelectedCount),
		"top1_cosine", semanticScore(observation.Rank.Top1, 1.0001), "top10_cosine", semanticScore(observation.Rank.Top10, 1.0001), "gap", semanticScore(observation.Rank.Gap, 2.0002),
		"admission_ms", semanticFinite(observation.AdmissionMS), "load_ms", semanticFinite(observation.LoadMS), "model_ms", semanticFinite(observation.ModelMS),
		"rank_ms", semanticFinite(observation.RankMS), "verify_ms", semanticFinite(observation.VerifyMS), "index_ms", semanticFinite(observation.IndexMS), "search_ms", semanticFinite(observation.SearchMS))
}
