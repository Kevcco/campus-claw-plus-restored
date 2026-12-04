//go:build semanticruntime

// Package semanticruntime exercises the real opt-in application constructor,
// verified MySQL TLS and DML account. Parser/gateway replies are synthetic;
// neither project model credentials nor the project wallet enter this fixture.
package semanticruntime

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"log/slog"
	"math/big"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/runtimeapp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
)

type synchronizedLog struct {
	sync.Mutex
	data bytes.Buffer
}

func (b *synchronizedLog) Write(p []byte) (int, error) {
	b.Lock()
	defer b.Unlock()
	return b.data.Write(p)
}
func (b *synchronizedLog) String() string { b.Lock(); defer b.Unlock(); return b.data.String() }

type runtimeFixture struct {
	t                                    *testing.T
	values                               map[string]string
	db                                   *sql.DB
	logs                                 synchronizedLog
	password                             string
	server                               *httptest.Server
	closeApp                             func() error
	access                               string
	parserBody                           string
	documentCalls, queryCalls, cancelled atomic.Int64
	delay                                atomic.Int64
	started                              chan struct{}
	responses                            []map[string]any
}

func readValues(t *testing.T) map[string]string {
	t.Helper()
	raw, err := os.ReadFile("/fixtures/test.env")
	if err != nil {
		t.Fatal("private disposable fixture unavailable")
	}
	out := map[string]string{}
	for _, line := range strings.Split(string(raw), "\n") {
		if key, value, ok := strings.Cut(line, "="); ok {
			out[key] = value
		}
	}
	return out
}
func lookup(values map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) { v, ok := values[k]; return v, ok }
}
func mustSQL(t *testing.T, db *sql.DB, query string, args ...any) {
	t.Helper()
	if _, err := db.Exec(query, args...); err != nil {
		t.Fatal("disposable SQL operation failed")
	}
}
func randomSecret(t *testing.T) string {
	t.Helper()
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		t.Fatal("random source")
	}
	return hex.EncodeToString(raw[:])
}

func newRuntimeFixture(t *testing.T, number, target int) *runtimeFixture {
	t.Helper()
	values := readValues(t)
	for _, key := range []string{"MYSQL_DSN", "MYSQL_MIGRATION_DSN"} {
		values[key] = strings.Replace(values[key], "/idf_test_0?", "/idf_test_"+strconv.Itoa(number)+"?", 1)
	}
	db, err := mysqlstore.OpenEnvironment(lookup(values), true)
	if err != nil {
		t.Fatal("offline fixture connection")
	}
	t.Cleanup(func() { db.Close() })
	if err = (migrations.Executor{DB: db, Database: "idf_test_" + strconv.Itoa(number)}).Up(context.Background(), target); err != nil {
		t.Fatal("offline exact migration failed")
	}
	f := &runtimeFixture{t: t, values: values, db: db, password: randomSecret(t), started: make(chan struct{}, 64), parserBody: "合成运行内容😀", responses: []map[string]any{}}
	seed := mysqlstore.Seed{Classes: []mysqlstore.SeedClass{{Key: "runtime-a", Name: "运行验收班"}}, Users: []mysqlstore.SeedUser{{Username: "runtime_teacher", Password: f.password, Role: "teacher", ClassKeys: []string{"runtime-a"}}}}
	if err = (&mysqlstore.Store{DB: db}).Initialize(context.Background(), seed, nil); err != nil {
		t.Fatal("offline identity fixture")
	}
	values["MODEL_GATEWAY_URL"] = "http://model-gateway:8093"
	values["MODEL_GATEWAY_TOKEN"] = randomSecret(t)
	values["AUTH_TRUSTED_PROXY_CIDRS"] = "127.0.0.1/32"
	f.server = httptest.NewUnstartedServer(nil)
	values["AUTH_TRUSTED_ORIGIN"] = "https://" + f.server.Listener.Addr().String()
	t.Cleanup(func() {
		if f.closeApp != nil {
			if err := f.closeApp(); err != nil {
				t.Error("application close")
			}
			f.closeApp = nil
		}
		f.server.Close()
		for _, v := range []string{f.password, f.access, values["MODEL_GATEWAY_TOKEN"], values["DOCUMENT_PARSER_TOKEN"], values["DOCUMENT_OCR_TOKEN"], values["MYSQL_DSN"], values["MYSQL_MIGRATION_DSN"]} {
			if v != "" && strings.Contains(f.logs.String(), v) {
				t.Error("private fixture data entered application logs")
			}
		}
	})
	return f
}

func (f *runtimeFixture) launch() {
	f.t.Helper()
	// The constructor only receives runtime keys. Any attempt to obtain offline
	// credentials, model API keys or budget identity is an immediate test failure.
	values := map[string]string{}
	for k, v := range f.values {
		if k != "MYSQL_MIGRATION_DSN" {
			values[k] = v
		}
	}
	consumer := func(k string) (string, bool) {
		if k == "MYSQL_MIGRATION_DSN" || strings.HasPrefix(k, "MODEL_SERVICE_") || strings.HasPrefix(k, "MODEL_BUDGET_") {
			f.t.Error("application read a forbidden consumer key")
			return "", false
		}
		v, ok := values[k]
		return v, ok
	}
	h, closeApp, err := runtimeapp.New(context.Background(), consumer, slog.New(slog.NewJSONHandler(&f.logs, nil)))
	if err != nil {
		f.t.Fatal("actual semantic application startup failed")
	}
	f.closeApp = closeApp
	if f.server.Config.Handler != nil {
		f.t.Fatal("initial launch requires a new fixture listener")
	}
	f.server.Config.Handler = h
	f.server.StartTLS()
	if f.server.Client().Transport.(*http.Transport).TLSClientConfig.InsecureSkipVerify {
		f.t.Fatal("HTTPS fixture bypassed trust")
	}
	if f.documentCalls.Load() != 0 || f.queryCalls.Load() != 0 {
		f.t.Fatal("startup dispatched a model probe")
	}
}

func (f *runtimeFixture) privateServer(port string, h http.Handler) *http.Server {
	f.t.Helper()
	l, err := net.Listen("tcp", "0.0.0.0:"+port)
	if err != nil {
		f.t.Fatal("private fixture listener")
	}
	s := &http.Server{Handler: h, ReadHeaderTimeout: time.Second}
	go s.Serve(l)
	f.t.Cleanup(func() { s.Close() })
	return s
}
func (f *runtimeFixture) parser() {
	f.privateServer("8091", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+f.values["DOCUMENT_PARSER_TOKEN"] {
			w.WriteHeader(401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/health" {
			io.WriteString(w, `{"status":"ok"}`)
			return
		}
		if r.URL.Path != "/v1/parse" || r.Method != "POST" {
			w.WriteHeader(404)
			return
		}
		io.Copy(io.Discard, r.Body)
		json.NewEncoder(w).Encode(map[string]any{"status": "ready", "body": f.parserBody, "source_page_count": 1, "locations": []any{map[string]any{"kind": "pdf_page", "unit": 1, "char_start": 0, "char_end": len([]rune(f.parserBody))}}})
	}))
}
func (f *runtimeFixture) gateway() *http.Server {
	return f.privateServer("8093", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+f.values["MODEL_GATEWAY_TOKEN"] {
			w.WriteHeader(401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path != "/internal/embeddings" || r.Method != "POST" {
			w.WriteHeader(404)
			return
		}
		var in semantic.EmbeddingRequest
		if json.NewDecoder(r.Body).Decode(&in) != nil || in.ProfileID != semantic.ProfileID || len(in.Inputs) != 1 {
			w.WriteHeader(400)
			return
		}
		if in.Purpose == "document" {
			f.documentCalls.Add(1)
			select {
			case f.started <- struct{}{}:
			default:
			}
			if delay := time.Duration(f.delay.Load()); delay > 0 {
				timer := time.NewTimer(delay)
				defer timer.Stop()
				select {
				case <-timer.C:
				case <-r.Context().Done():
					f.cancelled.Add(1)
					return
				}
			}
		} else {
			f.queryCalls.Add(1)
		}
		raw := make([]byte, semantic.VectorBytes)
		binary.LittleEndian.PutUint32(raw, 0x3f800000)
		sum := sha256.Sum256(raw)
		json.NewEncoder(w).Encode(map[string]any{"attempt_id": in.AttemptID, "profile_id": semantic.ProfileID, "dimensions": semantic.Dimensions, "vectors": []any{map[string]any{"index": 0, "sha256": hex.EncodeToString(sum[:]), "f32le_base64": base64.StdEncoding.EncodeToString(raw)}}, "usage": map[string]any{"prompt_tokens": 1, "total_tokens": 1, "provider_cost_usd": "0", "budget_units": 0}})
	}))
}
func (f *runtimeFixture) call(method, path string, body io.Reader, headers map[string]string, want int) []byte {
	f.t.Helper()
	r, err := http.NewRequest(method, f.server.URL+path, body)
	if err != nil {
		f.t.Fatal("request")
	}
	r.Header.Set("Origin", f.values["AUTH_TRUSTED_ORIGIN"])
	if f.access != "" {
		r.Header.Set("Authorization", "Bearer "+f.access)
	}
	if method == "POST" {
		r.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	client := f.server.Client()
	client.Timeout = 6 * time.Second
	res, err := client.Do(r)
	if err != nil {
		f.t.Fatal("verified runtime HTTPS transport")
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != want {
		f.t.Fatalf("runtime %s %s status=%d want=%d", method, path, res.StatusCode, want)
	}
	if strings.HasPrefix(path, "/api/v1/document-index") || strings.HasPrefix(path, "/api/v1/document-search") {
		var value any
		if json.Unmarshal(raw, &value) != nil {
			f.t.Fatal("business JSON")
		}
		if res.Header.Get("Cache-Control") != "no-store" || len(res.Header.Get("X-Request-ID")) != 32 {
			f.t.Fatal("runtime response headers")
		}
		f.responses = append(f.responses, map[string]any{"method": strings.ToLower(method), "path": strings.Split(path, "?")[0], "status": want, "body": value})
	}
	return raw
}
func (f *runtimeFixture) login() {
	raw, _ := json.Marshal(map[string]string{"username": "runtime_teacher", "password": f.password})
	var session identity.AuthSession
	if json.Unmarshal(f.call("POST", "/api/v1/auth/login", bytes.NewReader(raw), nil, 200), &session) != nil || session.AccessToken == "" {
		f.t.Fatal("runtime actual identity")
	}
	f.access = session.AccessToken
}
func (f *runtimeFixture) upload() {
	f.t.Helper()
	raw, err := os.ReadFile("/fixtures/development-positive.pdf")
	if err != nil {
		f.t.Fatal("public parser fixture")
	}
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	m.WriteField("title", "合成运行管线")
	part, err := m.CreateFormFile("file", "runtime.pdf")
	if err != nil {
		f.t.Fatal("multipart fixture")
	}
	part.Write(raw)
	m.Close()
	var out struct {
		DocumentID string `json:"id"`
	}
	if json.Unmarshal(f.call("POST", "/api/v1/documents", &b, map[string]string{"Content-Type": m.FormDataContentType(), "Idempotency-Key": "runtime-upload-key001"}, 202), &out) != nil || out.DocumentID == "" {
		f.t.Fatal("native upload acceptance")
	}
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		var state string
		if f.db.QueryRow("SELECT status FROM documents WHERE id=?", out.DocumentID).Scan(&state) != nil {
			f.t.Fatal("native parse status")
		}
		if state == "ready" {
			var epoch int
			if f.db.QueryRow("SELECT source_epoch FROM semantic_source_epochs WHERE class_id=1").Scan(&epoch) != nil || epoch != 1 {
				f.t.Fatal("native parse did not advance source epoch")
			}
			return
		}
		time.Sleep(30 * time.Millisecond)
	}
	f.t.Fatal("native parser worker did not publish")
}
func (f *runtimeFixture) rebuild(retry *string) string {
	body, _ := json.Marshal(semantic.RebuildInput{Force: false, RetryJobID: retry})
	var accepted semantic.Accepted
	if json.Unmarshal(f.call("POST", "/api/v1/document-index/rebuilds", bytes.NewReader(body), map[string]string{"Idempotency-Key": randomSecret(f.t)[:24]}, 202), &accepted) != nil || accepted.JobID == "" {
		f.t.Fatal("native rebuild")
	}
	return accepted.JobID
}
func (f *runtimeFixture) waitReady(job string) {
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		var state semantic.IndexStatus
		if json.Unmarshal(f.call("GET", "/api/v1/document-index?job_id="+job, nil, nil, 200), &state) != nil {
			f.t.Fatal("native status")
		}
		if state.Job != nil && state.Job.State == "succeeded" && state.State == "ready" {
			return
		}
		if state.Job != nil && state.Job.State == "failed" {
			f.t.Fatal("native build failed", state.Job.Failure)
		}
		time.Sleep(30 * time.Millisecond)
	}
	f.t.Fatal("native build did not finish")
}
func (f *runtimeFixture) export(name string, metadata map[string]any) {
	raw, err := json.Marshal(map[string]any{"responses": f.responses, "metadata": metadata})
	if err != nil || os.WriteFile("/evidence/semantic-runtime-"+name+".json", raw, 0644) != nil {
		f.t.Fatal("runtime safe evidence export")
	}
}

// DI-SC-15/23..25: actual native constructor uses verified MySQL and DML only;
// wrong CA/SAN and wrong exact schema all refuse without performing DDL.
func TestSemanticRuntimeExactSchemaVerifiedTLSAndNoDDL(t *testing.T) {
	f := newRuntimeFixture(t, 62, 9)
	f.values["AUTH_TRUSTED_ORIGIN"] = "https://campus.test"
	logger := slog.New(slog.NewJSONHandler(&f.logs, nil))
	var before int
	if f.db.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()").Scan(&before) != nil {
		t.Fatal("schema baseline")
	}
	appValues := map[string]string{}
	for k, v := range f.values {
		if k != "MYSQL_MIGRATION_DSN" {
			appValues[k] = v
		}
	}
	dml, err := mysqlstore.OpenEnvironment(lookup(appValues), false)
	if err != nil {
		t.Fatal("DML connector")
	}
	defer dml.Close()
	var cipher string
	if dml.QueryRow("SHOW SESSION STATUS LIKE 'Ssl_cipher'").Scan(new(string), &cipher) != nil || cipher == "" {
		t.Fatal("DML connection is not encrypted")
	}
	if _, err = dml.Exec("CREATE TABLE unauthorized_ddl(id INT)"); err == nil {
		t.Fatal("DML account acquired CREATE")
	}
	if _, err = dml.Exec("SELECT User FROM mysql.user LIMIT 1"); err == nil {
		t.Fatal("DML account acquired system database")
	}
	if h, closeApp, err := runtimeapp.NewOCR(context.Background(), lookup(appValues), logger); err == nil {
		closeApp()
		_ = h
		t.Fatal("legacy8 accepted schema9")
	}
	wrongCA := f.t.TempDir() + "/unrelated-ca.pem"
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal("CA fixture")
	}
	ca := &x509.Certificate{SerialNumber: big.NewInt(101), Subject: pkix.Name{CommonName: "Unrelated disposable CA"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der, err := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
	if err != nil || os.WriteFile(wrongCA, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600) != nil {
		t.Fatal("unrelated CA")
	}
	for _, change := range []func(map[string]string){func(v map[string]string) { v["MYSQL_CA_FILE"] = wrongCA }, func(v map[string]string) {
		v["MYSQL_DSN"] = strings.Replace(v["MYSQL_DSN"], "tcp(mysql:3306)", "tcp(mysql-wrong:3306)", 1)
	}} {
		values := map[string]string{}
		for k, v := range appValues {
			values[k] = v
		}
		change(values)
		if _, closeApp, err := runtimeapp.NewSemantic(context.Background(), lookup(values), logger); err == nil {
			closeApp()
			t.Fatal("untrusted CA or SAN accepted")
		}
	}
	f.launch()
	f.call("GET", "/health", nil, nil, 200)
	if err := f.closeApp(); err != nil {
		t.Fatal("native idle close")
	}
	f.closeApp = nil
	var after int
	if f.db.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()").Scan(&after) != nil || before != after {
		t.Fatal("startup changed schema")
	}
	old := newRuntimeFixture(t, 63, 8)
	if _, closeApp, err := runtimeapp.NewSemantic(context.Background(), lookup(old.values), logger); err == nil {
		closeApp()
		t.Fatal("semantic9 accepted schema8")
	}
	if err := (migrations.Executor{DB: old.db, Database: "idf_test_63"}).Check(context.Background(), 8); err != nil {
		t.Fatal("refused startup upgraded old8")
	}
	f.export("startup", map[string]any{"schema": 9, "old_schema": 8, "ssl_cipher_present": cipher != "", "ddl_refused": true, "system_database_refused": true, "wrong_ca_refused": true, "wrong_san_refused": true, "tables_before": before, "tables_after": after, "project_model_calls": 0})
}

func TestSemanticRuntimeNativeParserBuilderRPCAndDependencyIsolation(t *testing.T) {
	f := newRuntimeFixture(t, 64, 9)
	f.parser()
	gateway := f.gateway()
	f.launch()
	f.login()
	f.upload()
	job := f.rebuild(nil)
	f.waitReady(job)
	if f.documentCalls.Load() != 1 || f.queryCalls.Load() != 0 {
		t.Fatal("native single-source dispatch count")
	}
	f.call("GET", "/api/v1/document-search?q="+"%E8%BF%90%E8%A1%8C"+"&mode=hybrid", nil, nil, 200)
	if f.queryCalls.Load() != 1 {
		t.Fatal("native query did not reach fixed gateway")
	}
	gateway.Close()
	f.call("GET", "/api/v1/document-search?q=x&mode=vector", nil, nil, 503)
	f.call("GET", "/api/v1/document-search?q="+"%E8%BF%90%E8%A1%8C"+"&mode=keyword", nil, nil, 200)
	f.call("GET", "/health", nil, nil, 200)
	f.export("pipeline", map[string]any{"document_rpcs": f.documentCalls.Load(), "query_rpcs": f.queryCalls.Load(), "project_model_calls": 0, "parser_and_gateway": "synthetic protocol fixtures; native Go clients/worker/SQL are real"})
}

func TestSemanticRuntimeActualHeartbeatActiveCancelRestartAndExplicitRetry(t *testing.T) {
	f := newRuntimeFixture(t, 65, 9)
	f.parserBody = strings.Repeat("长运行😀", 8000)
	f.parser()
	f.gateway()
	f.delay.Store(int64(2 * time.Second))
	f.launch()
	f.login()
	f.upload()
	job := f.rebuild(nil)
	select {
	case <-f.started:
	case <-time.After(8 * time.Second):
		t.Fatal("native active model RPC absent")
	}
	started := time.Now()
	var lease time.Time
	if f.db.QueryRow("SELECT lease_until FROM semantic_index_jobs WHERE id=?", job).Scan(&lease) != nil {
		t.Fatal("native leased job")
	}
	deadline := time.Now().Add(27 * time.Second)
	var extension int64
	for time.Now().Before(deadline) {
		if f.db.QueryRow("SELECT TIMESTAMPDIFF(MICROSECOND,?,lease_until) FROM semantic_index_jobs WHERE id=?", lease, job).Scan(&extension) != nil {
			t.Fatal("native heartbeat state")
		}
		if extension >= 15_000_000 {
			break
		}
		time.Sleep(40 * time.Millisecond)
	}
	if extension < 15_000_000 || time.Since(started) < 19*time.Second {
		t.Fatal("native 20-second heartbeat did not extend lease")
	}
	heartbeatMS := time.Since(started).Milliseconds()
	// Drain old notifications and wait for a newly active request, so stopping
	// is checked against an in-flight network call rather than an idle worker.
	for len(f.started) > 0 {
		<-f.started
	}
	select {
	case <-f.started:
	case <-time.After(4 * time.Second):
		t.Fatal("no request active after heartbeat")
	}
	closeStarted := time.Now()
	closed := make(chan error, 1)
	go func() { closed <- f.closeApp() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal("native close failed")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("native active close did not cancel workers")
	}
	f.closeApp = nil
	closeMS := time.Since(closeStarted).Milliseconds()
	deadline = time.Now().Add(time.Second)
	for f.cancelled.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if f.cancelled.Load() == 0 {
		t.Fatal("active fixed RPC connection was not cancelled")
	}
	var state, reason string
	var processed int
	if f.db.QueryRow("SELECT state,failure_reason,processed FROM semantic_index_jobs WHERE id=?", job).Scan(&state, &reason, &processed) != nil || state != "failed" || reason != "worker_interrupted" || processed < 1 {
		t.Fatal("stopped native build did not retain explicit failed history")
	}
	calls := f.documentCalls.Load()
	f.delay.Store(0)
	// Close the old transport/listener before changing the constructor origin.
	f.server.Close()
	f.server = httptest.NewUnstartedServer(nil)
	f.values["AUTH_TRUSTED_ORIGIN"] = "https://" + f.server.Listener.Addr().String()
	h, closer, err := runtimeapp.NewSemantic(context.Background(), lookup(f.values), slog.New(slog.NewJSONHandler(&f.logs, nil)))
	if err != nil {
		t.Fatal("native restart")
	}
	f.closeApp = closer
	f.server.Config.Handler = h
	f.server.StartTLS()
	f.login()
	time.Sleep(2200 * time.Millisecond)
	if f.documentCalls.Load() != calls {
		t.Fatal("restart automatically repeated a dispatched model attempt")
	}
	newJob := f.rebuild(&job)
	if newJob == job {
		t.Fatal("explicit retry reused old job")
	}
	f.waitReady(newJob)
	var total int
	if f.db.QueryRow("SELECT source_count FROM semantic_index_jobs WHERE id=?", newJob).Scan(&total) != nil {
		t.Fatal("read persistent retry source count")
	}
	if f.documentCalls.Load()-calls != int64(total-processed) {
		t.Fatalf("explicit retry did not reuse only settled artifacts: sent=%d total=%d settled=%d", f.documentCalls.Load()-calls, total, processed)
	}
	f.export("lifecycle", map[string]any{"actual_heartbeat_elapsed_ms": heartbeatMS, "lease_extension_us": extension, "active_close_ms": closeMS, "cancelled_rpcs": f.cancelled.Load(), "saved_before_stop": processed, "retry_total": total, "retry_document_rpcs": f.documentCalls.Load() - calls, "restart_automatic_rpcs": 0, "project_model_calls": 0, "scope": "real constructor/20s clock/SQL/Go RPC cancellation and graceful in-process restart; not SIGKILL/PID1 or a native provider"})
}
