package config

import (
	"encoding/base64"
	"errors"
)

// OCR is consumed only by the explicit B assembly until atomic activation.
type OCR struct{ URL, Token string }

// ReadOCR never reads another service's token, a proxy or a user URL.
func ReadOCR(lookup func(string) (string, bool)) (OCR, error) {
	u, _ := lookup("DOCUMENT_OCR_URL")
	token, _ := lookup("DOCUMENT_OCR_TOKEN")
	key, e := base64.RawURLEncoding.Strict().DecodeString(token)
	if u != "http://document-ocr:8092" || e != nil || len(key) != 32 || len(token) != 43 || base64.RawURLEncoding.EncodeToString(key) != token {
		return OCR{}, errors.New("private OCR configuration invalid")
	}
	return OCR{URL: u, Token: token}, nil
}
