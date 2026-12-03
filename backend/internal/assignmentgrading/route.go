package assignmentgrading

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"image"
	_ "image/png"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
)

const RoutePolicy = "content-coverage-v1"

type RouteRecommendation struct {
	Mode     string `json:"mode"`
	Reason   string `json:"reason"`
	Policy   string `json:"policy"`
	Files    int    `json:"files"`
	Pages    int    `json:"pages"`
	Complete bool   `json:"complete"`
}

// Recommendation does not call a model, alter the chosen setting or modify originals.
func RecommendRoute(ctx context.Context, answer string, files []assignments.File, render func(context.Context, string, []byte) ([]assistant.VisionPage, error)) RouteRecommendation {
	out := RouteRecommendation{Mode: "ocr", Reason: "作答具有可用文字，建议读取文字后批改。", Policy: RoutePolicy, Files: len(files), Complete: true}
	manual := func(why string) RouteRecommendation {
		out.Mode = "manual"
		out.Reason = why
		out.Complete = false
		return out
	}
	if len(files) > 6 {
		return manual("附件数量超出本轮覆盖范围，请人工核对原件。")
	}
	graphical := false
	for _, f := range files {
		if ctx.Err() != nil {
			return manual("检查未完成，请重新检查或查看原件。")
		}
		if strings.Contains(f.Text, "页") && (strings.Contains(f.Text, "缺失") || strings.Contains(f.Text, "未提交") || strings.Contains(f.Text, "未提供") || strings.Contains(f.Text, "仅有封面")) {
			return manual("附件文字提示有作答页缺失，请先核对原件完整性；本次不生成分数。")
		}
		if f.MediaType == "text/plain" || f.MediaType == "application/vnd.openxmlformats-officedocument.wordprocessingml.document" {
			if strings.TrimSpace(f.Text) == "" || len([]rune(f.Text)) > 20000 {
				return manual("有附件没有完整可用文字，请人工核对原件。")
			}
			if f.MediaType != "text/plain" {
				archive, e := zip.NewReader(bytes.NewReader(f.Data), int64(len(f.Data)))
				if e != nil {
					return manual("Word 结构无法核验，请查看原件。")
				}
				for _, entry := range archive.File {
					if strings.HasPrefix(entry.Name, "word/media/") {
						return manual("Word 包含图片，文字不能覆盖全部作答，请查看原件或另交图片/PDF。")
					}
				}
			}
			continue
		}
		if f.MediaType != "image/png" && f.MediaType != "image/jpeg" && f.MediaType != "application/pdf" {
			return manual("附件格式不能完整覆盖，请查看原件。")
		}
		if render == nil {
			return manual("页图服务暂不可用，请查看原件。")
		}
		pages, e := render(ctx, f.ID, f.Data)
		if e != nil || len(pages) == 0 || out.Pages+len(pages) > 12 {
			return manual("附件页图不完整或超过 12 页，本次不能确认完整覆盖。")
		}
		for i, p := range pages {
			if p.FileID != f.ID || p.Page != i+1 {
				return manual("页码或附件归属不连续，请人工核对原件。")
			}
			if blankPage(p.PNG) {
				return manual("检测到空白页，无法确定是否漏交，请先核对原件。")
			}
			if p.Geometry == nil || !p.Geometry.TextOnly || strings.TrimSpace(f.Text) == "" {
				graphical = true
			}
		}
		out.Pages += len(pages)
	}
	if len(files) == 0 && (strings.TrimSpace(answer) == "" || answer == assignments.AttachmentReviewAnswer) {
		return manual("没有可读取的作答，请人工确认。")
	}
	if graphical {
		out.Mode = "vision"
		out.Reason = "附件含图片、扫描内容或关键版式，建议覆盖全部页图后看原卷批改。"
	}
	return out
}
func blankPage(encoded string) bool {
	raw, e := base64.StdEncoding.Strict().DecodeString(encoded)
	if e != nil {
		return false
	}
	img, _, e := image.Decode(bytes.NewReader(raw))
	if e != nil {
		return false
	}
	b := img.Bounds()
	if b.Empty() {
		return true
	}
	// Only an entirely near-white rendered page is called blank. Sparse writing
	// must not disappear through grid sampling or a percentage threshold.
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, blue, a := img.At(x, y).RGBA()
			if a > 0 && (r < 64000 || g < 64000 || blue < 64000) {
				return false
			}
		}
	}
	return true
}
