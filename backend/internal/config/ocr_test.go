package config

import (
	"encoding/base64"
	"strings"
	"testing"
)

func TestOCRConfigurationExactOriginAndCanonicalSecret(t *testing.T) {
	valid := map[string]string{"DOCUMENT_OCR_URL": "http://document-ocr:8092", "DOCUMENT_OCR_TOKEN": base64.RawURLEncoding.EncodeToString(make([]byte, 32))}
	read := func(values map[string]string) (OCR, error) {
		return ReadOCR(func(k string) (string, bool) {
			if k != "DOCUMENT_OCR_URL" && k != "DOCUMENT_OCR_TOKEN" {
				t.Fatal("read unrelated input", k)
			}
			v, ok := values[k]
			return v, ok
		})
	}
	if got, e := read(valid); e != nil || got.URL != valid["DOCUMENT_OCR_URL"] || got.Token != valid["DOCUMENT_OCR_TOKEN"] {
		t.Fatal("valid exact configuration rejected")
	}
	for _, key := range []string{"DOCUMENT_OCR_URL", "DOCUMENT_OCR_TOKEN"} {
		for _, value := range []string{"", " ", "\t", "\n", " " + valid[key], valid[key] + " ", "private-value-must-not-appear"} {
			v := map[string]string{"DOCUMENT_OCR_URL": valid["DOCUMENT_OCR_URL"], "DOCUMENT_OCR_TOKEN": valid["DOCUMENT_OCR_TOKEN"]}
			v[key] = value
			got, e := read(v)
			if e == nil || got != (OCR{}) || strings.Contains(e.Error(), value) && len(value) > 1 {
				t.Fatal("invalid input accepted or disclosed", key)
			}
		}
		v := map[string]string{}
		for k, value := range valid {
			if k != key {
				v[k] = value
			}
		}
		if _, e := read(v); e == nil {
			t.Fatal("missing required key accepted", key)
		}
	}
	for _, origin := range []string{"http://document-ocr:8092/", "http://document-ocr:8092/health", "http://document-ocr:8092?x=1", "http://document-ocr:8092#x", "http://user@document-ocr:8092", "http://127.0.0.1:8092", "https://document-ocr:8092", "http://document-ocr.evil:8092", "http://document-parser:8091"} {
		if _, e := read(map[string]string{"DOCUMENT_OCR_URL": origin, "DOCUMENT_OCR_TOKEN": valid["DOCUMENT_OCR_TOKEN"]}); e == nil {
			t.Fatal("unapproved origin accepted")
		}
	}
	for _, token := range []string{strings.Repeat("a", 42), strings.Repeat("a", 44), strings.Repeat("a", 42) + "B", valid["DOCUMENT_OCR_TOKEN"] + "=", strings.Repeat("é", 43)} {
		if _, e := read(map[string]string{"DOCUMENT_OCR_URL": valid["DOCUMENT_OCR_URL"], "DOCUMENT_OCR_TOKEN": token}); e == nil {
			t.Fatal("noncanonical secret accepted")
		}
	}
}
