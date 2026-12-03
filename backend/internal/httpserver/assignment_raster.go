package httpserver

import (
	"image"
	"image/color"
)

// Only a sparse, elongated dark-ink region qualifies for the single-line path.
// Normal photographs and multi-line pages retain all decoded pixels.
func assignmentRaster(source image.Image) (image.Image, bool) {
	b := source.Bounds()
	w, h := b.Dx(), b.Dy()
	ink := 0
	x0, y0, x1, y1 := w, h, 0, 0
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if color.GrayModel.Convert(source.At(b.Min.X+x, b.Min.Y+y)).(color.Gray).Y < 100 {
				ink++
				x0 = min(x0, x)
				y0 = min(y0, y)
				x1 = max(x1, x+1)
				y1 = max(y1, y+1)
			}
		}
	}
	iw, ih := x1-x0, y1-y0
	if ink < 30 || ink*100 > w*h*3 || iw < 8 || ih < 8 || max(iw, ih) < 3*min(iw, ih) {
		return source, false
	}
	vertical := ih > iw
	// A wide sparse region can contain several lines. Do not collapse it into
	// PSM 7: a blank band between lines must keep the full-page OCR path.
	major, minor := iw, ih
	if vertical {
		major, minor = ih, iw
	}
	gap, started := 0, false
	for row := 0; row < minor; row++ {
		count := 0
		for col := 0; col < major; col++ {
			x, y := x0+col, y0+row
			if vertical {
				x, y = x0+row, y0+col
			}
			if color.GrayModel.Convert(source.At(b.Min.X+x, b.Min.Y+y)).(color.Gray).Y < 100 {
				count++
			}
		}
		if count == 0 {
			if started {
				gap++
			}
		} else {
			if started && gap >= max(3, minor/12) {
				return source, false
			}
			started, gap = true, 0
		}
	}
	width, height := iw+40, ih+40
	if vertical {
		width, height = ih+40, iw+40
	}
	out := image.NewGray(image.Rect(0, 0, width, height))
	for i := range out.Pix {
		out.Pix[i] = 255
	}
	for y := y0; y < y1; y++ {
		for x := x0; x < x1; x++ {
			value := uint8(255)
			if color.GrayModel.Convert(source.At(b.Min.X+x, b.Min.Y+y)).(color.Gray).Y < 100 {
				value = 0
			}
			dx, dy := x-x0+20, y-y0+20
			if vertical {
				dx, dy = ih-1-(y-y0)+20, x-x0+20
			}
			out.SetGray(dx, dy, color.Gray{Y: value})
		}
	}
	return out, true
}
