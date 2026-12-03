package publicaudit

import (
	"net/http"
	"testing"
)

func TestClassroomCorrectionAuditPreservesSubmissionIDAtMaxPublicationVersion(t *testing.T) {
	const path = "/api/v1/submissions/12/grade/publications/18446744073709551615/mistakes/4/correction"
	action, id := describe(http.MethodPut, path, true)
	if action != "correction.save" || id != "12" {
		t.Fatalf("got audit action %q for object %q", action, id)
	}
	action, _ = describe(http.MethodPut, path, false)
	if action != "" {
		t.Fatalf("default audit unexpectedly registered %q", action)
	}
}
