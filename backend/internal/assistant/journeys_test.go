package assistant

import (
	"net/url"
	"testing"
)

func TestJourneyFilterBoundaries(t *testing.T) {
	for _, query := range []string{"", "assignment_id=9223372036854775807&page=10000&page_size=50&state=saved", "from=2026-11-29T00%3A00%3A00%2B08%3A00&to=2026-11-30T00%3A00%3A00%2B08%3A00"} {
		q, e := url.ParseQuery(query)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = ParseReviewFilter(q, false); e != nil {
			t.Fatalf("valid filter: %s: %v", query, e)
		}
	}
	for _, query := range []string{"class_id=2", "user_id=1", "page=0", "page=01", "page=10001", "page_size=51", "page=1&page=2", "state=", "state=mastered", "assignment_id=9223372036854775808", "assignment_id=01", "from=2026-11-29T00:00:00Z", "from=2026-02-30T00:00:00Z&to=2026-03-01T00:00:00Z", "from=2026-11-30T00:00:00Z&to=2026-11-29T00:00:00Z", "from=2025-01-01T00:00:00Z&to=2026-11-29T00:00:00Z"} {
		q, _ := url.ParseQuery(query)
		if _, e := ParseReviewFilter(q, false); e == nil {
			t.Fatalf("accepted invalid filter %s", query)
		}
	}
	if _, e := ParseReviewFilter(url.Values{"state": {"all"}}, true); e == nil {
		t.Fatal("progress accepted correction filter")
	}
}
