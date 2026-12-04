package httpserver

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestAssignmentRasterSparseAndOrdinary(t *testing.T) {
	im := image.NewGray(image.Rect(0, 0, 400, 800))
	for i := range im.Pix {
		im.Pix[i] = 255
	}
	for y := 200; y < 500; y++ {
		for x := 190; x < 205; x++ {
			im.SetGray(x, y, color.Gray{Y: 0})
		}
	}
	out, line := assignmentRaster(im)
	if !line || out.Bounds().Dx() <= out.Bounds().Dy() {
		t.Fatal("sparse vertical writing not oriented")
	}
	solid := image.NewGray(image.Rect(0, 0, 300, 300))
	_, line = assignmentRaster(solid)
	if line {
		t.Fatal("ordinary dark image was cropped")
	}
}
func TestAssignmentSparseMultipleLinesKeepFullRaster(t *testing.T) {
	for _, vertical := range []bool{false, true} {
		im := image.NewGray(image.Rect(0, 0, 1000, 1000))
		for i := range im.Pix {
			im.Pix[i] = 255
		}
		for _, row := range []int{100, 145} {
			for y := row; y < row+15; y++ {
				for x := 100; x < 500; x++ {
					if vertical {
						im.SetGray(y, x, color.Gray{Y: 0})
					} else {
						im.SetGray(x, y, color.Gray{Y: 0})
					}
				}
			}
		}
		out, line := assignmentRaster(im)
		if line || out != im {
			t.Fatal("multiple answer lines routed as one line")
		}
	}
}

func TestAssignmentJPEGTrailingDataUsesPixels(t *testing.T) {
	im := image.NewRGBA(image.Rect(0, 0, 20, 20))
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, im, nil); err != nil {
		t.Fatal(err)
	}
	raw := append(encoded.Bytes(), []byte("phone-trailer")...)
	calls := 0
	ws := Workspace{Recognize: func(ctx context.Context, b []byte) ([]byte, string) {
		calls++
		if _, err := png.Decode(bytes.NewReader(b)); err != nil {
			t.Error("OCR did not receive canonical PNG")
		}
		return nil, "unsupported_content"
	}}
	_, err := ws.extractAssignmentFile(context.Background(), "photo.jpg", raw)
	if err != nil || calls != 1 {
		t.Fatal("valid JPEG was blocked before OCR")
	}
	if _, err = ws.extractAssignmentFile(context.Background(), "bad.jpg", []byte("not jpeg")); err == nil {
		t.Fatal("corrupt image accepted")
	}
}
func TestAssignmentLocalPhotoPreparation(t *testing.T) {
	dir := os.Getenv("ASSIGNMENT_PHOTO_FIXTURES")
	if dir == "" {
		t.Skip("private local reproduction only")
	}
	for _, name := range []string{"image-1", "image-2"} {
		raw, err := os.ReadFile(filepath.Join(dir, name+".jpg"))
		if err != nil {
			t.Fatal(err)
		}
		im, _, err := image.Decode(bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		prepared, line := assignmentRaster(im)
		var b bytes.Buffer
		if err = png.Encode(&b, prepared); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(dir, name+"-prepared.png"), b.Bytes(), 0600); err != nil {
			t.Fatal(err)
		}
		t.Log(name, "single_line", line)
	}
}
