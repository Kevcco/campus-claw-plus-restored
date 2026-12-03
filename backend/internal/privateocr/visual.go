package privateocr

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type PageGeometry struct {
	TextOnly       bool    `json:"text_only"`
	Page           int     `json:"page"`
	OriginalWidth  float64 `json:"original_width"`
	OriginalHeight float64 `json:"original_height"`
	Width          int     `json:"width"`
	Height         int     `json:"height"`
	SHA256         string  `json:"sha256"`
	PNG            string  `json:"png_base64"`
}

func (c *Client) VisualPages(ctx context.Context, id string, input []byte) ([]assistant.VisionPage, error) {
	if len(input) == 0 || len(input) > 4<<20 {
		return nil, identity.ErrInvalid
	}
	status, raw, err := c.call(ctx, "POST", "/internal/visual-pages", input)
	if err != nil || status != 200 {
		return nil, identity.ErrUnavailable
	}
	var result struct {
		Status string         `json:"status"`
		Pages  []PageGeometry `json:"pages"`
	}
	if strictjson.Decode(raw, &result) != nil || result.Status != "needs_review" || len(result.Pages) < 1 || len(result.Pages) > 12 {
		return nil, identity.ErrInvalid
	}
	pages := make([]assistant.VisionPage, 0, len(result.Pages))
	for i, page := range result.Pages {
		if page.Page != i+1 || page.Width < 1 || page.Height < 1 || page.Width > 10000 || page.Height > 10000 || page.Width*page.Height > 2000000 || page.OriginalWidth <= 0 || page.OriginalHeight <= 0 {
			return nil, identity.ErrInvalid
		}
		data, err := base64.StdEncoding.Strict().DecodeString(page.PNG)
		digest := sha256.Sum256(data)
		if err != nil || hex.EncodeToString(digest[:]) != page.SHA256 {
			return nil, identity.ErrInvalid
		}
		pages = append(pages, assistant.VisionPage{FileID: id, Page: page.Page, SHA256: page.SHA256, PNG: page.PNG,
			Geometry: &assistant.PageGeometry{OriginalWidth: page.OriginalWidth, OriginalHeight: page.OriginalHeight, Width: page.Width, Height: page.Height, TextOnly: page.TextOnly}})
	}
	return pages, nil
}
