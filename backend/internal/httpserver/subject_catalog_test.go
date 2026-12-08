package httpserver

import "testing"

func TestSubjectPageUsesExplicitUnclassifiedAndRejectsAmbiguity(t *testing.T) {
	for _, sample := range []struct {
		raw, subject string
		page         int
	}{
		{"", "", 0},
		{"subject=&page=1", "", 1},
		{"page=2&subject=%E6%95%B0%E5%AD%A6", "数学", 2},
	} {
		subject, page, err := subjectPage(sample.raw)
		if err != nil || page != sample.page || subject != sample.subject {
			t.Fatalf("subjectPage(%q) = %q, %d, %v", sample.raw, subject, page, err)
		}
	}
	for _, bad := range []string{"subject=math", "page=1&subject=math&subject=physics", "page=1&page=1&subject=",
		"page=01&subject=", "page=0&subject=", "page=2147483648&subject=", "page=1&subject=%20", "page=1&subject=%00",
		"page=1&subject=%E5%BE%85%E5%BD%92%E7%B1%BB", "class_id=1&page=1&subject="} {
		if _, _, err := subjectPage(bad); err == nil {
			t.Errorf("accepted ambiguous or invalid query %q", bad)
		}
	}
}
