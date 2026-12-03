//go:build integration && boundedrisk

package integration

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

// Bounded histogram: no response bodies, tokens, or per-request samples in reports.
type riskHistogram struct {
	Bins          [6002]uint64
	Count, Errors uint64
	MaxMS         float64
}

func (h *riskHistogram) add(ms float64, ok bool) {
	i := int(math.Ceil(ms))
	if i < 0 {
		i = 0
	}
	if i >= len(h.Bins) {
		i = len(h.Bins) - 1
	}
	h.Bins[i]++
	h.Count++
	if !ok {
		h.Errors++
	}
	if ms > h.MaxMS {
		h.MaxMS = ms
	}
}

func (h *riskHistogram) merge(other *riskHistogram) {
	for i, n := range other.Bins {
		h.Bins[i] += n
	}
	h.Count += other.Count
	h.Errors += other.Errors
	if other.MaxMS > h.MaxMS {
		h.MaxMS = other.MaxMS
	}
}

func (h *riskHistogram) percentile(q float64) int {
	if h.Count == 0 {
		return 0
	}
	want := uint64(math.Ceil(q * float64(h.Count)))
	var n uint64
	for i, count := range h.Bins {
		n += count
		if n >= want {
			return i
		}
	}
	return len(h.Bins) - 1
}

type riskMetrics struct {
	Requests  uint64  `json:"requests"`
	Errors    uint64  `json:"errors"`
	ErrorRate float64 `json:"error_rate"`
	RPS       float64 `json:"rps"`
	P50       int     `json:"p50_ms"`
	P95       int     `json:"p95_ms"`
	P99       int     `json:"p99_ms"`
	Max       float64 `json:"max_ms"`
}

func (h *riskHistogram) summary(seconds float64) riskMetrics {
	rate := 0.0
	if h.Count != 0 {
		rate = float64(h.Errors) / float64(h.Count)
	}
	return riskMetrics{h.Count, h.Errors, rate, float64(h.Count) / seconds, h.percentile(.5), h.percentile(.95), h.percentile(.99), h.MaxMS}
}

func TestRiskHistogramBoundaries(t *testing.T) {
	var h riskHistogram
	for i := 1; i <= 100; i++ {
		h.add(float64(i), i != 100)
	}
	if h.percentile(.5) != 50 || h.percentile(.95) != 95 || h.percentile(.99) != 99 || h.Errors != 1 {
		t.Fatal("risk percentile/error arithmetic")
	}
	var overflow riskHistogram
	overflow.add(10000, false)
	h.merge(&overflow)
	if h.Count != 101 || h.MaxMS != 10000 || h.percentile(1) != 6001 {
		t.Fatal("bounded overflow must remain a failure")
	}
}

type riskRequest struct {
	name, method, path, user, key string
	body                          []byte
	want                          int
	canonical                     []byte
}

func riskCanonical(raw []byte) ([]byte, error) {
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, err
	}
	delete(body, "request_id")
	return json.Marshal(body)
}

func riskDo(f *atBusinessFixture, client *http.Client, c riskRequest) (float64, bool) {
	start := time.Now()
	req, err := http.NewRequest(c.method, f.server.URL+c.path, bytes.NewReader(c.body))
	if err != nil {
		return 0, false
	}
	req.Header.Set("Authorization", "Bearer "+f.users[c.user].Body.AccessToken)
	req.Header.Set("Content-Type", "application/json")
	if c.key != "" {
		req.Header.Set("Idempotency-Key", c.key)
	}
	resp, err := client.Do(req)
	if err != nil {
		return float64(time.Since(start).Microseconds()) / 1000, false
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
	resp.Body.Close()
	canonical, parseErr := riskCanonical(raw)
	ok := err == nil && parseErr == nil && len(raw) <= 65536 && resp.StatusCode == c.want &&
		resp.Header.Get("Cache-Control") == "no-store" && len(resp.Header.Get("X-Request-ID")) == 32 && bytes.Equal(canonical, c.canonical)
	return float64(time.Since(start).Microseconds()) / 1000, ok
}

type riskStage struct {
	Concurrency        int                    `json:"concurrency"`
	Seconds            float64                `json:"elapsed_seconds"`
	MeasurementSeconds int                    `json:"scheduled_seconds"`
	Metrics            riskMetrics            `json:"total"`
	Cases              map[string]riskMetrics `json:"cases"`
	BurstRequests      int                    `json:"burst_requests"`
	BurstErrors        int                    `json:"burst_errors"`
	BurstTableDelta    []int                  `json:"burst_table_delta"`
	RowsUnchanged      bool                   `json:"rows_unchanged_during_load"`
	HeapAlloc          uint64                 `json:"go_heap_alloc_bytes"`
	Passed             bool                   `json:"passed"`
}

func TestRiskBoundedHTTPSLoad(t *testing.T) {
	if os.Getenv("CAMPUS_RISK_LOAD") != "1" {
		t.Skip("opt-in bounded load: npm run verify:risk")
	}
	path := os.Getenv("CAMPUS_RISK_REPORT")
	if path != "/fixtures/risk-load.json" {
		t.Fatal("risk report path must be isolated fixture output")
	}
	// Keep normal auth, TLS, limits and queries. Only the in-memory test log sink
	// is replaced: collecting an unlimited bytes.Buffer would bias memory results.
	f := atBusinessSetup(t, 69)
	f.server.Close()
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	base := httpserver.IdentityHandler(logger, f.auth, f.repo, config.Identity{}, identity.NewLimiter(nil))
	base = httpserver.MaterialsHandler(logger, f.auth, &materials.Service{Repo: f.repo}, "https://campus.test", materials.NewLimiter(nil), base)
	f.server = httptest.NewTLSServer(httpserver.AssignmentsHandler(logger, f.auth, f.service, "https://campus.test", base))
	t.Cleanup(f.server.Close)
	client := f.server.Client()
	client.Timeout = 6 * time.Second
	transport := client.Transport.(*http.Transport).Clone()
	transport.MaxIdleConns = 200
	transport.MaxIdleConnsPerHost = 200
	transport.MaxConnsPerHost = 200
	transport.ForceAttemptHTTP2 = false
	client.Transport = transport
	t.Cleanup(transport.CloseIdleConnections)
	a := f.create(t, "Bounded synthetic load")
	stages := []riskStage{}
	report := map[string]any{"schema": 1, "workload": "HTTPS/TLS real auth and MySQL; 25% each own submission, own task, denied cross-class, idempotent replay", "closed_loop": true, "warmup_seconds": 2, "measurement_seconds": 15, "histogram_resolution_ms": 1, "log_sink": "discard only in load fixture", "model_calls": 0, "go_version": runtime.Version(), "gomaxprocs": runtime.GOMAXPROCS(0)}
	defer func() {
		report["stages"] = stages
		report["passed"] = len(stages) == 4 && !t.Failed()
		data, err := json.MarshalIndent(report, "", "  ")
		if err != nil || os.WriteFile(filepath.Clean(path), append(data, '\n'), 0600) != nil {
			t.Error("risk report write failed")
		}
	}()
	for _, concurrency := range []int{25, 50, 100, 200} {
		stage := riskStage{Concurrency: concurrency, MeasurementSeconds: 15, Cases: map[string]riskMetrics{}}
		key := fmt.Sprintf("%032d", concurrency)
		body := atJSON(t, map[string]any{"answer": "bounded synthetic response", "assignment_version": 1})
		before := atCounts(t, f.db)
		start := make(chan struct{})
		replies := make(chan []byte, concurrency)
		for i := 0; i < concurrency; i++ {
			go func() {
				<-start
				req, _ := http.NewRequest("POST", f.server.URL+"/api/v1/assignments/"+a.ID+"/submissions", bytes.NewReader(body))
				req.Header.Set("Authorization", "Bearer "+f.users["student-a"].Body.AccessToken)
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("Idempotency-Key", key)
				resp, err := client.Do(req)
				if err != nil {
					replies <- nil
					return
				}
				raw, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
				resp.Body.Close()
				if err != nil || resp.StatusCode != 202 || len(raw) > 65536 {
					replies <- nil
					return
				}
				canonical, err := riskCanonical(raw)
				if err != nil {
					replies <- nil
					return
				}
				replies <- canonical
			}()
		}
		close(start)
		var accepted []byte
		for i := 0; i < concurrency; i++ {
			reply := <-replies
			if len(reply) == 0 {
				stage.BurstErrors++
				continue
			}
			if accepted == nil {
				accepted = reply
			}
			if !bytes.Equal(accepted, reply) {
				stage.BurstErrors++
			}
		}
		stage.BurstRequests = concurrency
		after := atCounts(t, f.db)
		stage.BurstTableDelta = make([]int, len(before))
		unique := true
		for i := range before {
			stage.BurstTableDelta[i] = after[i] - before[i]
			if stage.BurstTableDelta[i] != 1 {
				unique = false
			}
		}
		if stage.BurstErrors != 0 || !unique {
			stages = append(stages, stage)
			t.Fatal("load concurrent write burst violated single result")
		}
		var ids struct {
			SubmissionID string `json:"submission_id"`
			TaskID       string `json:"task_id"`
		}
		if json.Unmarshal(accepted, &ids) != nil || ids.SubmissionID == "" || ids.TaskID == "" {
			t.Fatal("load burst identifiers")
		}
		cases := []riskRequest{
			{name: "own-submission", method: "GET", path: "/api/v1/submissions/" + ids.SubmissionID, user: "student-a", want: 200},
			{name: "own-task", method: "GET", path: "/api/v1/tasks/" + ids.TaskID, user: "student-a", want: 200},
			{name: "cross-class-denied", method: "GET", path: "/api/v1/submissions/" + ids.SubmissionID, user: "student-b", want: 404},
			{name: "idempotent-replay", method: "POST", path: "/api/v1/assignments/" + a.ID + "/submissions", user: "student-a", key: key, body: body, want: 202},
		}
		for i := range cases {
			c := &cases[i]
			raw, _ := f.call(t, c.method, c.path, c.user, c.key, c.body, c.want)
			c.canonical, _ = riskCanonical(raw)
		}
		run := func(duration time.Duration) ([]riskHistogram, time.Duration) {
			out := make(chan []riskHistogram, concurrency)
			barrier := make(chan struct{})
			began := time.Now()
			end := began.Add(duration)
			var wg sync.WaitGroup
			for worker := 0; worker < concurrency; worker++ {
				wg.Add(1)
				go func(offset int) {
					defer wg.Done()
					local := make([]riskHistogram, len(cases))
					<-barrier
					for n := offset; time.Now().Before(end); n++ {
						idx := n % len(cases)
						ms, ok := riskDo(f, client, cases[idx])
						local[idx].add(ms, ok)
					}
					out <- local
				}(worker)
			}
			close(barrier)
			wg.Wait()
			close(out)
			elapsed := time.Since(began)
			merged := make([]riskHistogram, len(cases))
			for local := range out {
				for i := range local {
					merged[i].merge(&local[i])
				}
			}
			return merged, elapsed
		}
		warm, _ := run(2 * time.Second)
		for i := range warm {
			if warm[i].Errors != 0 {
				stages = append(stages, stage)
				t.Fatal("load warmup request failed; stop escalation")
			}
		}
		rowsBefore := atCounts(t, f.db)
		measured, elapsed := run(15 * time.Second)
		var total riskHistogram
		for i := range measured {
			total.merge(&measured[i])
			stage.Cases[cases[i].name] = measured[i].summary(elapsed.Seconds())
		}
		stage.Seconds = elapsed.Seconds()
		stage.Metrics = total.summary(elapsed.Seconds())
		stage.RowsUnchanged = fmt.Sprint(rowsBefore) == fmt.Sprint(atCounts(t, f.db))
		var memory runtime.MemStats
		runtime.ReadMemStats(&memory)
		stage.HeapAlloc = memory.HeapAlloc
		stage.Passed = total.Count >= 200 && total.Errors == 0 && stage.Metrics.P95 <= 2000 && stage.Metrics.P99 <= 5000 && stage.RowsUnchanged
		stages = append(stages, stage)
		t.Logf("RISK concurrency=%d requests=%d rps=%.2f p95=%dms p99=%dms errors=%d", concurrency, total.Count, stage.Metrics.RPS, stage.Metrics.P95, stage.Metrics.P99, total.Errors)
		if !stage.Passed {
			t.Fatal("load admission failed; later concurrency levels not run")
		}
		transport.CloseIdleConnections()
		time.Sleep(time.Second)
	}
}
