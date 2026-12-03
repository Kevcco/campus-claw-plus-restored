package privateocr

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

func TestVisualPageGeometryDigestAndNoTruncation(t *testing.T) {
	data := []byte("bounded native raster fixture")
	hash := sha256.Sum256(data)
	for _, name := range []string{"good", "bad-digest", "missing-page", "too-many-pixels", "missing-original-size"} {
		t.Run(name, func(t *testing.T) {
			page := PageGeometry{Page: 1, OriginalWidth: 2400, OriginalHeight: 1600, Width: 1200, Height: 800, SHA256: fmt.Sprintf("%x", hash), PNG: base64.StdEncoding.EncodeToString(data)}
			switch name {
			case "bad-digest":
				page.SHA256 = "bad"
			case "missing-page":
				page.Page = 2
			case "too-many-pixels":
				page.Width = 3000
			case "missing-original-size":
				page.OriginalWidth = 0
			}
			c := client(t, func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/internal/visual-pages" {
					t.Error("wrong path")
				}
				w.Header().Set("Content-Type", "application/json")
				json.NewEncoder(w).Encode(map[string]any{"status": "needs_review", "pages": []PageGeometry{page}})
			})
			pages, err := c.VisualPages(context.Background(), "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", []byte("%PDF-test"))
			if name != "good" {
				if err == nil {
					t.Fatal("invalid page accepted")
				}
				return
			}
			if err != nil || len(pages) != 1 || pages[0].Geometry == nil || pages[0].Geometry.OriginalWidth != 2400 || pages[0].Geometry.Width != 1200 {
				t.Fatal("original-to-derived mapping lost", err)
			}
			raw, _ := json.Marshal(pages[0])
			var wire map[string]any
			json.Unmarshal(raw, &wire)
			if len(wire) != 4 {
				t.Fatal("geometry should not be sent as provider content")
			}
		})
	}
}
