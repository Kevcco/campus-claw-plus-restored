//go:build semanticruntime && semanticproject

package semanticruntime

import (
	"encoding/json"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

// Explicit opt-in only. Normal semanticruntime and repository tests cannot
// enable this case. The runner binds one fixed, single-use three-attempt plan.
func TestSemanticProjectNativeBoundedPipeline(t *testing.T) {
	if os.Getenv("SEMANTIC_PROJECT_SMOKE") != "project-smoke-v1" && os.Getenv("SEMANTIC_PROJECT_SMOKE") != "project-smoke-v2" && os.Getenv("SEMANTIC_PROJECT_SMOKE") != "project-smoke-v3" && os.Getenv("SEMANTIC_PROJECT_SMOKE") != "project-smoke-v4" && os.Getenv("SEMANTIC_PROJECT_SMOKE") != "project-smoke-v5" {
		t.Fatal("explicit bounded project runner required")
	}
	for _, k := range []string{"MODEL_SERVICE_EMBEDDING_API_KEY", "MODEL_BUDGET_EXPECTED_IDENTITY", "MODEL_SERVICE_CHAT_API_KEY"} {
		if os.Getenv(k) != "" {
			t.Fatal("gateway-only input reached backend")
		}
	}
	f := newRuntimeFixture(t, 64, 9)
	f.values["MODEL_GATEWAY_URL"], f.values["MODEL_GATEWAY_TOKEN"] = os.Getenv("MODEL_GATEWAY_URL"), os.Getenv("MODEL_GATEWAY_TOKEN")
	if f.values["MODEL_GATEWAY_URL"] != "http://model-gateway:8093" || len(f.values["MODEL_GATEWAY_TOKEN"]) != 64 {
		t.Fatal("fixed backend model configuration unavailable")
	}
	metadata := map[string]any{"maximum_provider_attempts": 3, "query_requests": 0, "parser": "synthetic protocol fixture with self-authored text; provider is native", "completed": false}
	defer func() { f.export("project", metadata) }()
	f.parserBody = "语义检索运行验收：同一班级的课程资料可以由教师发布，学生只能读取本班已发布内容。"
	if os.Getenv("SEMANTIC_PROJECT_SMOKE") == "project-smoke-v4" {
		f.parserBody = "课程资料检索验收：本班教师发布阅读材料，同班学生可以搜索并查看对应的原文出处。"
	}
	if os.Getenv("SEMANTIC_PROJECT_SMOKE") == "project-smoke-v5" {
		f.parserBody = "学习资料检索验证：任课教师上传并发布课程阅读资料，学生可以按问题找到本班材料的原文段落。"
	}
	f.parser()
	f.launch()
	f.login()
	f.upload()
	job := f.rebuild(nil)
	metadata["job_id"] = job
	deadline := time.Now().Add(12 * time.Second)
	for {
		var status semantic.IndexStatus
		if json.Unmarshal(f.call("GET", "/api/v1/document-index?job_id="+job, nil, nil, 200), &status) != nil {
			t.Fatal("native project build status invalid")
		}
		if status.Job != nil && status.Job.State == "failed" {
			metadata["failure_reason"] = status.Job.Failure
			t.Fatal("native project build failed; no automatic retry")
		}
		if status.State == "ready" && status.Job != nil && status.Job.State == "succeeded" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("native project build did not complete within supervisory wait")
		}
		time.Sleep(100 * time.Millisecond)
	}
	var artifacts, settled int
	if f.db.QueryRow("SELECT COUNT(*) FROM semantic_vector_artifacts").Scan(&artifacts) != nil || artifacts != 1 {
		t.Fatal("native document artifact count")
	}
	if f.db.QueryRow("SELECT COUNT(*) FROM semantic_embedding_attempts WHERE state='settled'").Scan(&settled) != nil || settled != 1 {
		t.Fatal("native document settlement count")
	}
	metadata["document_artifacts"], metadata["settled_document_intents"] = artifacts, settled
	for n, mode := range []string{"vector", "hybrid"} {
		metadata["query_requests"] = n + 1
		started := time.Now()
		raw := f.call("GET", "/api/v1/document-search?mode="+mode+"&q="+url.QueryEscape(f.parserBody), nil, nil, 200)
		metadata[mode+"_duration_ms"] = time.Since(started).Milliseconds()
		var result struct {
			Mode  string `json:"mode"`
			Items []struct {
				Quote      string `json:"quote"`
				DocumentID string `json:"document_id"`
			} `json:"items"`
		}
		if json.Unmarshal(raw, &result) != nil || string(result.Mode) != mode || len(result.Items) != 1 || result.Items[0].Quote != f.parserBody {
			t.Fatal("native query did not return exact authorized source")
		}
	}
	metadata["completed"] = true
	t.Log("DI-SC-20/23/24 native project one document and vector/hybrid query reached exact current default Go application and real provider")
}
