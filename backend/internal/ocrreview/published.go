package ocrreview

import "github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"

// ValidPublishedContent permits original-image visibility only for a genuine
// reviewed revision. Callers bind the class and head pointer in their own read
// transaction so list counts and original downloads use the same snapshot.
func ValidPublishedContent(revision int, body string, rawPages []byte) bool {
	if revision < 2 || revision > 2147483647 {
		return false
	}
	var pages []Page
	if strictjson.Decode(rawPages, &pages) != nil {
		return false
	}
	expected, err := content(pages)
	return err == nil && expected == body
}
