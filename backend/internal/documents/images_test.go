package documents

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func imageInput(t *testing.T, format string) []byte {
	t.Helper()
	var b bytes.Buffer
	p := image.NewRGBA(image.Rect(0, 0, 3, 2))
	p.Set(1, 1, color.White)
	var e error
	if format == "png" {
		e = png.Encode(&b, p)
	} else {
		e = jpeg.Encode(&b, p, nil)
	}
	if e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}

func TestImageOriginalInputBoundsAndExplicitAdmission(t *testing.T) {
	for _, format := range []string{"png", "jpeg"} {
		raw := imageInput(t, format)
		if _, e := PrepareUpload("课程", "x."+format, raw); e == nil {
			t.Fatal("default admitted image")
		}
		u, e := PrepareUploadWithImages("  课程  ", "x."+format, raw)
		if e != nil || u.Title != "课程" || u.Format != format || !bytes.Equal(u.Raw, raw) {
			t.Fatal("valid original changed", e)
		}
		for _, bad := range [][]byte{raw[:len(raw)-1], append(append([]byte(nil), raw...), 0), {}} {
			if _, e := PrepareUploadWithImages("课程", "x."+format, bad); e == nil {
				t.Fatal("structural corruption accepted")
			}
		}
		other := "png"
		if format == "png" {
			other = "jpeg"
		}
		if _, e := PrepareUploadWithImages("课程", "x."+other, raw); e == nil {
			t.Fatal("mismatched signature")
		}
	}
	raw := imageInput(t, "png")
	mutated := append([]byte(nil), raw...)
	mutated[29] ^= 1
	if _, e := PrepareUploadWithImages("课程", "x.png", mutated); e == nil {
		t.Fatal("CRC accepted")
	}
	pixels := append([]byte(nil), raw...)
	binary.BigEndian.PutUint32(pixels[16:20], 4000)
	binary.BigEndian.PutUint32(pixels[20:24], 5001)
	binary.BigEndian.PutUint32(pixels[29:33], crc32.ChecksumIEEE(pixels[12:29]))
	if _, e := PrepareUploadWithImages("课程", "x.png", pixels); e == nil {
		t.Fatal("20MP+ accepted")
	}
	chunk := append([]byte{0, 0, 0, 8}, []byte("acTL")...)
	chunk = append(chunk, 0, 0, 0, 1, 0, 0, 0, 0)
	sum := make([]byte, 4)
	binary.BigEndian.PutUint32(sum, crc32.ChecksumIEEE(chunk[4:]))
	chunk = append(chunk, sum...)
	animated := append(append(append([]byte(nil), raw[:33]...), chunk...), raw[33:]...)
	if _, e := PrepareUploadWithImages("课程", "x.png", animated); e == nil {
		t.Fatal("APNG accepted")
	}
	if _, e := PrepareUploadWithImages("课程", "x.png", make([]byte, MaxFile+1)); e != ErrTooLarge {
		t.Fatal("file limit")
	}
}

func TestImageOriginalSnapshotKeepsNeedsOCRAndNeverReady(t *testing.T) {
	d := sample().Document
	d.Format = "png"
	d.Status = "needs_ocr"
	d.Attempts = 0
	d.Pages = ptr(1)
	d.Updated = d.Created
	u := Upload{Title: d.Title, Format: d.Format, Raw: make([]byte, d.Size)}
	raw, _ := json.Marshal(d)
	if ValidDocument(d) || ValidSnapshot(raw, d.ID, u) || !ValidSnapshotWithImages(raw, d.ID, u, true) {
		t.Fatal("explicit image snapshot compatibility")
	}
	for _, change := range []func(*Document){func(d *Document) { d.Attempts = 1 }, func(d *Document) { d.Status = "ready" }, func(d *Document) { d.Pages = ptr(2) }, func(d *Document) { d.Failure = ptr("corrupt") }} {
		v := d
		change(&v)
		if ValidDocumentWithImages(v, true) {
			t.Fatal("fake image metadata")
		}
	}
	detail := Detail{Document: d, Locations: []Location{}}
	if !ValidDetailWithImages(detail, true) {
		t.Fatal("image original detail")
	}
	detail.Body = ptr("invented OCR")
	if ValidDetailWithImages(detail, true) {
		t.Fatal("invented original text")
	}
}
