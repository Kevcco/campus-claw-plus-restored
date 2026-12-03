package httpserver

import (
	"bytes"
	"encoding/binary"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

func attachmentText(data []byte) (string, error) {
	var text string
	if len(data) >= 2 && (bytes.Equal(data[:2], []byte{255, 254}) || bytes.Equal(data[:2], []byte{254, 255})) {
		if len(data)%2 != 0 {
			return "", identity.ErrInvalid
		}
		var order binary.ByteOrder = binary.BigEndian
		if data[0] == 255 {
			order = binary.LittleEndian
		}
		units := make([]uint16, 0, (len(data)-2)/2)
		for i := 2; i < len(data); i += 2 {
			units = append(units, order.Uint16(data[i:i+2]))
		}
		for i := 0; i < len(units); i++ {
			if units[i] >= 0xd800 && units[i] <= 0xdbff {
				if i+1 == len(units) || units[i+1] < 0xdc00 || units[i+1] > 0xdfff {
					return "", identity.ErrInvalid
				}
				i++
			} else if units[i] >= 0xdc00 && units[i] <= 0xdfff {
				return "", identity.ErrInvalid
			}
		}
		text = string(utf16.Decode(units))
	} else {
		if !utf8.Valid(data) {
			return "", identity.ErrInvalid
		}
		text = strings.TrimPrefix(string(data), "\uFEFF")
	}
	if strings.IndexByte(text, 0) >= 0 {
		return "", identity.ErrInvalid
	}
	return text, nil
}
