package assignmentgrading

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"math"
	"regexp"
)

// The reviewed evidence ships with the application. An environment boolean is
// only a request, never approval. Any route/executor change invalidates approval.
//
//go:embed quality_approval.json executor.go route.go quality.go
var qualityFiles embed.FS

type QualityApproval struct {
	Approved          bool    `json:"approved"`
	Reason            string  `json:"reason"`
	Code              string  `json:"code_sha256"`
	Model             string  `json:"model_binding_sha256"`
	Corpus            string  `json:"corpus_sha256"`
	Report            string  `json:"report_sha256"`
	Policy            string  `json:"policy"`
	Samples           int     `json:"samples"`
	Readable          int     `json:"readable"`
	Suggestions       int     `json:"suggestions"`
	UnreadableCorrect int     `json:"unreadable_correct"`
	MAE               float64 `json:"mae"`
	WithinFive        int     `json:"within_five"`
	MajorErrors       int     `json:"major_errors"`
	F1                float64 `json:"f1"`
	Actionable        int     `json:"actionable"`
	Fabrications      int     `json:"fabrications"`
	RepeatSamples     int     `json:"repeat_samples"`
	RepeatRange       float64 `json:"repeat_range"`
	RepeatConsistent  int     `json:"repeat_consistent"`
	EvidenceGain      float64 `json:"evidence_gain"`
	MAEReduction      float64 `json:"mae_reduction"`
	NoRegression      bool    `json:"no_regression"`
	P95MS             float64 `json:"p95_ms"`
	MaxMS             float64 `json:"max_ms"`
}

func RouteCodeDigest() string {
	h := sha256.New()
	for _, name := range []string{"executor.go", "route.go", "quality.go"} {
		b, _ := qualityFiles.ReadFile(name)
		h.Write([]byte(name))
		h.Write([]byte{0})
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil))
}
func ValidQualityApproval(q QualityApproval, code, model string) bool {
	for _, v := range []float64{q.MAE, q.F1, q.RepeatRange, q.EvidenceGain, q.MAEReduction, q.P95MS, q.MaxMS} {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return false
		}
	}
	sha := regexp.MustCompile(`^[a-f0-9]{64}$`)
	return q.Approved && q.Code == code && q.Model == model && sha.MatchString(code) && sha.MatchString(model) && sha.MatchString(q.Corpus) && sha.MatchString(q.Report) && q.Policy == RoutePolicy && q.Samples == 40 && q.Readable == 32 && q.Suggestions >= 29 && q.Suggestions <= 32 && q.UnreadableCorrect == 8 && q.MAE >= 0 && q.MAE <= 5 && q.WithinFive >= 29 && q.WithinFive <= q.Suggestions && q.MajorErrors == 0 && q.F1 >= .85 && q.F1 <= 1 && q.Actionable >= 29 && q.Actionable <= q.Suggestions && q.Fabrications == 0 && q.RepeatSamples == 10 && q.RepeatRange >= 0 && q.RepeatRange <= 5 && q.RepeatConsistent >= 9 && q.RepeatConsistent <= 10 && (q.EvidenceGain >= .1 || q.MAEReduction >= .2) && q.NoRegression && q.P95MS > 0 && q.P95MS <= 30000 && q.MaxMS >= q.P95MS && q.MaxMS <= 60000
}
func AutoApproved(model string) bool {
	b, e := qualityFiles.ReadFile("quality_approval.json")
	if e != nil {
		return false
	}
	var q QualityApproval
	if json.Unmarshal(b, &q) != nil {
		return false
	}
	return ValidQualityApproval(q, RouteCodeDigest(), model)
}
