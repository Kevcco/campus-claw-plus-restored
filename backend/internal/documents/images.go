package documents

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

func IsImage(format string) bool { return format == "png" || format == "jpeg" }

// PrepareUploadWithImages is explicit candidate assembly only. DecodeConfig
// never allocates the raster or interprets EXIF orientation as pixel geometry.
func PrepareUploadWithImages(title, filename string, raw []byte) (Upload, error) {
	if len(raw) > MaxFile {
		return Upload{}, ErrTooLarge
	}
	if u, e := PrepareUpload(title, filename, raw); e == nil {
		return u, nil
	}
	name := strings.ToLower(filename)
	format := ""
	if strings.HasSuffix(name, ".png") && bytes.HasPrefix(raw, []byte("\x89PNG\r\n\x1a\n")) {
		format = "png"
	}
	if (strings.HasSuffix(name, ".jpg") || strings.HasSuffix(name, ".jpeg")) && bytes.HasPrefix(raw, []byte{255, 216, 255}) {
		format = "jpeg"
	}
	// Reuse title/length validation without admitting a new default format.
	validated, e := PrepareUpload(title, "title.pdf", []byte("%PDF-"))
	if e != nil || format == "" {
		return Upload{}, identity.ErrInvalid
	}
	config, decoded, e := image.DecodeConfig(bytes.NewReader(raw))
	if e != nil || decoded != format || config.Width < 1 || config.Height < 1 || int64(config.Width)*int64(config.Height) > 20000000 {
		return Upload{}, identity.ErrInvalid
	}
	if format == "png" && !validPNGStructure(raw) {
		return Upload{}, identity.ErrInvalid
	}
	if format == "jpeg" && !validJPEGStructure(raw) {
		return Upload{}, identity.ErrInvalid
	}
	return Upload{Title: validated.Title, Format: format, Raw: raw}, nil
}

func validPNGStructure(raw []byte) bool {
	offset, data, ended := 8, false, false
	for offset < len(raw) {
		if len(raw)-offset < 12 {
			return false
		}
		size := uint64(binary.BigEndian.Uint32(raw[offset : offset+4]))
		end64 := uint64(offset) + size + 12
		if end64 > uint64(len(raw)) {
			return false
		}
		end := int(end64)
		kind := string(raw[offset+4 : offset+8])
		for _, c := range raw[offset+4 : offset+8] {
			if !(c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z') {
				return false
			}
		}
		if raw[offset+6]&32 != 0 || crc32.ChecksumIEEE(raw[offset+4:end-4]) != binary.BigEndian.Uint32(raw[end-4:end]) {
			return false
		}
		if offset == 8 && (kind != "IHDR" || size != 13) || offset != 8 && kind == "IHDR" {
			return false
		}
		switch kind {
		case "acTL", "fcTL", "fdAT":
			return false
		case "IDAT":
			data = true
		case "IEND":
			if size != 0 || !data || end != len(raw) {
				return false
			}
			ended = true
		case "IHDR", "PLTE", "tRNS":
		default:
			if raw[offset+4]&32 == 0 {
				return false
			}
		}
		offset = end
	}
	return ended
}

func validJPEGStructure(raw []byte) bool {
	offset, scan := 2, false
	for offset < len(raw) {
		if raw[offset] != 255 {
			return false
		}
		for offset < len(raw) && raw[offset] == 255 {
			offset++
		}
		if offset == len(raw) {
			return false
		}
		marker := raw[offset]
		offset++
		if marker == 217 {
			return scan && offset == len(raw)
		}
		if marker == 0 || marker == 216 || marker >= 208 && marker <= 215 || offset+2 > len(raw) {
			return false
		}
		size := int(binary.BigEndian.Uint16(raw[offset : offset+2]))
		if size < 2 || size > len(raw)-offset {
			return false
		}
		if marker == 226 && bytes.HasPrefix(raw[offset+2:offset+size], []byte("MPF\x00")) {
			return false
		}
		offset += size
		if marker == 218 {
			scan = true
			for offset < len(raw) {
				if raw[offset] != 255 {
					offset++
					continue
				}
				next := offset + 1
				for next < len(raw) && raw[next] == 255 {
					next++
				}
				if next == len(raw) {
					return false
				}
				if raw[next] == 0 || raw[next] >= 208 && raw[next] <= 215 {
					offset = next + 1
					continue
				}
				break
			}
		}
	}
	return false
}

func ValidDocumentWithImages(d Document, enabled bool) bool {
	if !IsImage(d.Format) {
		return ValidDocument(d)
	}
	if !enabled || d.Status != "needs_ocr" || d.Attempts != 0 || d.Pages == nil || *d.Pages != 1 || d.Failure != nil {
		return false
	}
	// The existing validator owns all shared identity/title/time/size bounds.
	old := d
	old.Format = "pdf"
	old.Attempts = 1
	return ValidDocument(old)
}

func ValidDetailWithImages(d Detail, enabled bool) bool {
	if !IsImage(d.Document.Format) {
		return ValidDetail(d)
	}
	return ValidDocumentWithImages(d.Document, enabled) && d.Body == nil && d.Locations != nil && len(d.Locations) == 0
}
