package assistant

import (
	"net/url"
	"testing"
)

func TestActivityFiltersRejectOverridesAndUnboundedWindows(t *testing.T) {
	for _, q := range []string{"class_id=2", "user_id=2", "days=8", "days=07", "days=7&days=30", "page=0", "page=10001", "page_size=51", "kind=chat", "state=approved", "page=+1"} {
		v, e := url.ParseQuery(q)
		if e != nil {
			continue
		}
		if _, e = ParseActivityFilter(v); e == nil {
			t.Fatalf("accepted %q", q)
		}
	}
	q, _ := url.ParseQuery("days=30&kind=grading&state=unknown&page=2&page_size=50")
	f, e := ParseActivityFilter(q)
	if e != nil || f.Days != 30 || f.Page != 2 || f.Size != 50 || f.State != "unknown" {
		t.Fatal(f, e)
	}
}
