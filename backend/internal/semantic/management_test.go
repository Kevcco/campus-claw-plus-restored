package semantic

import (
	"strings"
	"testing"
)

func TestDI23RebuildInputsBindForceRetryAndFixedProfile(t *testing.T) {
	a := RebuildInput{}
	id := "1"
	b := RebuildInput{RetryJobID: &id}
	c := RebuildInput{Force: true}
	if !ValidRebuild(a) || !ValidRebuild(b) || !ValidRebuild(c) || RebuildDigest(a) == RebuildDigest(b) || RebuildDigest(a) == RebuildDigest(c) {
		t.Fatal("rebuild payload identity")
	}
	if ValidRebuild(RebuildInput{Force: true, RetryJobID: &id}) {
		t.Fatal("force retry ambiguity")
	}
	for _, bad := range []string{"", "0", "01", "-1", "9223372036854775808"} {
		if ValidRebuild(RebuildInput{RetryJobID: &bad}) {
			t.Fatal("invalid retry id")
		}
	}
}

func TestDI23OriginalAcceptedSnapshotRemainsClosedAndRefreshable(t *testing.T) {
	raw, err := AcceptedBytes("1")
	if err != nil || !ValidAccepted(raw, "1") {
		t.Fatal("accepted snapshot", err)
	}
	for _, bad := range []string{strings.Replace(string(raw), "job_id=1", "job_id=2", 1), strings.Replace(string(raw), `"accepted"`, `null`, 1), strings.Replace(string(raw), `"status":`, `"status":"accepted","status":`, 1), strings.Replace(string(raw), `{`, `{"role":"teacher",`, 1)} {
		if ValidAccepted([]byte(bad), "1") {
			t.Fatal("ambiguous receipt accepted")
		}
	}
	if ValidAccepted(raw, "2") {
		t.Fatal("different job receipt")
	}
	if _, err = AcceptedBytes("01"); err == nil {
		t.Fatal("bad id receipt")
	}
}

func TestDI23PersistentJobStateProgressAndFailureBoundaries(t *testing.T) {
	n := 2
	failure := "worker_interrupted"
	for _, job := range []Job{{ID: "1", State: "queued"}, {ID: "1", State: "running", Processed: 1, Total: &n}, {ID: "1", State: "succeeded", Processed: 2, Total: &n}, {ID: "1", State: "failed", Processed: 1, Total: &n, Failure: &failure, CanRetry: true}} {
		if !ValidJob(job) {
			t.Fatal("valid job refused", job.State)
		}
	}
	for _, job := range []Job{{ID: "1", State: "succeeded", Processed: 1, Total: &n}, {ID: "1", State: "succeeded"}, {ID: "1", State: "running", Processed: 3, Total: &n}, {ID: "1", State: "queued", Failure: &failure}, {ID: "1", State: "failed"}, {ID: "1", State: "queued", CanRetry: true}} {
		if ValidJob(job) {
			t.Fatal("invalid job accepted", job.State)
		}
	}
}
