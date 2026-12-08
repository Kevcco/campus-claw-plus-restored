package httpserver

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPracticeRequestBodyBoundary(t *testing.T) {
	const limit = 65536
	const valid = `{"request_id":"abc"}`
	padded := valid + strings.Repeat(" ", limit-len(valid))
	for _, tc := range []struct {
		name, media, body string
		status            int
	}{
		{"exact", "application/json; charset=utf-8", padded, 200},
		{"excess", "application/json", padded + " ", 413},
		{"non-JSON", "text/plain", valid, 400},
		{"unknown", "application/json", `{"user_id":"1"}`, 400},
		{"duplicate", "application/json", `{"request_id":"a","request_id":"b"}`, 400},
		{"truncated", "application/json", `{"request_id":`, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/practice/drafts", strings.NewReader(tc.body))
			r.Header.Set("Content-Type", tc.media)
			var body struct {
				Request string `json:"request_id"`
			}
			w := httptest.NewRecorder()
			if err := practiceBody(r, &body); err != nil {
				writePracticeError(w, err)
			}
			if w.Code != tc.status {
				t.Fatalf("status %d, want %d", w.Code, tc.status)
			}
			if tc.status == 200 && body.Request != "abc" {
				t.Fatal("valid body dropped")
			}
			if tc.status == 413 && !strings.Contains(w.Body.String(), "PAYLOAD_TOO_LARGE") {
				t.Fatal(w.Body.String())
			}
		})
	}
}
