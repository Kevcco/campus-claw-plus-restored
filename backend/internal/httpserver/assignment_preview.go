package httpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"image/png"
)

// Previews use the existing isolated renderer, never a model or PDF scripts.
// One bounded PNG is returned; the original remains available for download.
func (ws *Workspace) assignmentPreview(ctx context.Context, f assignments.File, page int) (any, error) {
	if f.MediaType != "application/pdf" || page < 1 || page > 12 {
		return nil, identity.ErrInvalid
	}
	if ws == nil || ws.VisualRender == nil {
		return nil, identity.ErrUnavailable
	}
	pages, err := ws.VisualRender(ctx, f.ID, f.Data)
	if err != nil {
		return nil, err
	}
	if len(pages) < 1 || len(pages) > 12 || page > len(pages) {
		return nil, identity.ErrInvalid
	}
	p := pages[page-1]
	if p.FileID != f.ID || p.Page != page || len(p.PNG) > 12<<20 {
		return nil, identity.ErrUnavailable
	}
	data, err := base64.StdEncoding.Strict().DecodeString(p.PNG)
	digest := sha256.Sum256(data)
	if err != nil || hex.EncodeToString(digest[:]) != p.SHA256 {
		return nil, identity.ErrUnavailable
	}
	geometry, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || geometry.Width < 1 || geometry.Height < 1 || int64(geometry.Width)*int64(geometry.Height) > 2000000 {
		return nil, identity.ErrUnavailable
	}
	return map[string]any{"file_id": f.ID, "original_sha256": f.SHA256, "page": page, "total_pages": len(pages), "sha256": p.SHA256, "png_base64": p.PNG}, nil
}
