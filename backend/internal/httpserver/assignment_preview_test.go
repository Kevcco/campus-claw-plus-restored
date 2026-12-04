package httpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"image"
	"image/png"
	"testing"
)

func TestAssignmentPreviewRejectsWrongPageAndCorruptDerivative(t *testing.T) {
	var b bytes.Buffer
	_ = png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 2, 2)))
	hash := sha256.Sum256(b.Bytes())
	for _, kind := range []string{"valid", "wrong-file", "wrong-page", "wrong-hash", "empty", "too-many", "non-png"} {
		t.Run(kind, func(t *testing.T) {
			p := assistant.VisionPage{FileID: "owned", Page: 1, PNG: base64.StdEncoding.EncodeToString(b.Bytes()), SHA256: hex.EncodeToString(hash[:])}
			if kind == "wrong-file" {
				p.FileID = "foreign"
			}
			if kind == "wrong-page" {
				p.Page = 2
			}
			if kind == "wrong-hash" {
				p.SHA256 = "bad"
			}
			if kind == "non-png" {
				p.PNG = base64.StdEncoding.EncodeToString([]byte("<script>"))
				h := sha256.Sum256([]byte("<script>"))
				p.SHA256 = hex.EncodeToString(h[:])
			}
			pages := []assistant.VisionPage{p}
			if kind == "empty" {
				pages = nil
			}
			if kind == "too-many" {
				pages = make([]assistant.VisionPage, 13)
			}
			ws := &Workspace{VisualRender: func(context.Context, string, []byte) ([]assistant.VisionPage, error) { return pages, nil }}
			_, err := ws.assignmentPreview(context.Background(), assignments.File{ID: "owned", MediaType: "application/pdf"}, 1)
			if (err == nil) != (kind == "valid") {
				t.Fatalf("unexpected acceptance: %v", err)
			}
		})
	}
}
