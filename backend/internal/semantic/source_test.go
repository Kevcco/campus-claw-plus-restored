package semantic

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
)

func parsedFixture(t *testing.T, id, chunk string) Source {
	t.Helper()
	c := documents.Citation{ID: id, ChunkID: chunk, Version: 1, Title: "课😀<&", Location: documents.Location{Kind: "docx_paragraph", Unit: 1, Start: 0, End: 3}, Quote: "文😀字", URL: "/api/v1/documents/" + id}
	s, err := ParsedSource(c, 1)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestDI22CanonicalManifestPreservesUnicodeAndLiteralEscapes(t *testing.T) {
	raw, err := canonicalJSON(map[string]any{"😀": []any{1, "<&\u2028\u2029", `literal\u2028`}, "a": map[string]any{"z": 2, "b": true}})
	want := "{\"a\":{\"b\":true,\"z\":2},\"😀\":[1,\"<&\u2028\u2029\",\"literal\\\\u2028\"]}"
	if err != nil || string(raw) != want {
		t.Fatalf("canonical Unicode mismatch %q %v", raw, err)
	}
	if key := sourceKey([]any{"parsed", "10", 1, "20"}); key != "788460eb491ff7f2cf88cfa02e40168f67681066ad139faf5a356c0f97764ba3" {
		t.Fatalf("canonical source key: %s", key)
	}
}

func TestDI23ManifestFreshnessOrderAndGenerationIdentity(t *testing.T) {
	a, b := parsedFixture(t, "2", "1"), parsedFixture(t, "10", "2")
	c, err := ReviewedSource(OCRCitation{DocumentID: "10", Title: "已发布", Revision: 2, Page: 1, Start: 0, End: 2, Quote: "核对", URL: "/api/v1/documents/10/ocr-revisions/2"}, 1)
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := NewSnapshot("1", 18446744073709551615, []Source{a, c, b})
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Sources[0].Key != b.Key || snapshot.Sources[1].Key != c.Key || snapshot.Sources[2].Key != a.Key {
		t.Fatal("ranking order changed")
	}
	other, err := NewSnapshot("1", 18446744073709551615, []Source{b, a, c})
	if err != nil || other.Digest != snapshot.Digest || !bytes.Equal(snapshot.Manifest, other.Manifest) {
		t.Fatal("input order changed manifest")
	}
	var manifest Manifest
	if json.Unmarshal(snapshot.Manifest, &manifest) != nil || manifest.SourceEpoch != "18446744073709551615" || manifest.ProfileID != ProfileID {
		t.Fatal("manifest fields")
	}
	for i := 1; i < len(manifest.Sources); i++ {
		if manifest.Sources[i-1].Key >= manifest.Sources[i].Key {
			t.Fatal("manifest order")
		}
	}
	changed, err := NewSnapshot("1", 1, []Source{a, b, c})
	if err != nil || changed.Digest == snapshot.Digest {
		t.Fatal("epoch omitted")
	}
	id, err := GenerationID(snapshot, strings.Repeat("a", 32))
	if err != nil || len(id) != 64 {
		t.Fatal("generation", err)
	}
	newID, _ := GenerationID(snapshot, strings.Repeat("b", 32))
	if id == newID {
		t.Fatal("nonce ignored")
	}
	if _, err = GenerationID(snapshot, strings.Repeat("A", 32)); err == nil {
		t.Fatal("invalid nonce")
	}
	empty, err := NewSnapshot("1", 0, nil)
	if err != nil || !bytes.Contains(empty.Manifest, []byte(`"sources":[]`)) {
		t.Fatal("empty manifest must be complete array")
	}
}

func TestDI22ManifestRejectsAmbiguousOrChangedSources(t *testing.T) {
	a := parsedFixture(t, "1", "1")
	if _, err := NewSnapshot("1", 0, []Source{a, a}); err == nil {
		t.Fatal("duplicate source")
	}
	if _, err := NewSnapshot("01", 0, []Source{a}); err == nil {
		t.Fatal("noncanonical class")
	}
	for _, change := range []func(*Source){func(s *Source) { s.Key = strings.Repeat("f", 64) }, func(s *Source) { s.InputDigest = strings.Repeat("f", 64) }, func(s *Source) { s.QuoteDigest = strings.Repeat("f", 64) }, func(s *Source) { s.Ordinal = 0 }, func(s *Source) { s.Citation.OCR = &OCRCitation{} }} {
		b := a
		change(&b)
		if _, err := NewSnapshot("1", 0, []Source{b}); err == nil {
			t.Fatal("changed source accepted")
		}
	}
	for _, revision := range []int{0, 1, 2147483648} {
		if _, err := ReviewedSource(OCRCitation{DocumentID: "1", Title: "核对", Revision: revision, Page: 1, Start: 0, End: 1, Quote: "字"}, 1); err == nil {
			t.Fatal("unpublished revision accepted")
		}
	}
	if _, err := ReviewedSource(OCRCitation{DocumentID: "1", Title: "核对", Revision: 2, Page: 1, Start: 0, End: 1, Quote: "字", URL: "/api/v1/documents/2/ocr-revisions/2"}, 1); err == nil {
		t.Fatal("cross-document OCR URL accepted")
	}
	if _, err := ReviewedSource(OCRCitation{DocumentID: "1", Title: "核对", Revision: 2, Page: 1, Start: 0, End: 1, Quote: "字"}, 1); err == nil {
		t.Fatal("missing required OCR URL accepted")
	}
	bad := *a.Citation.Parsed
	bad.Location.End++
	if _, err := ParsedSource(bad, 1); err == nil {
		t.Fatal("offset mismatch")
	}
	bad = *a.Citation.Parsed
	bad.Title = "\xff"
	if _, err := ParsedSource(bad, 1); err == nil {
		t.Fatal("invalid UTF8 replaced silently")
	}
	bad = *a.Citation.Parsed
	bad.Quote = "字\x00文"
	if _, err := ParsedSource(bad, 1); err == nil {
		t.Fatal("control char")
	}
}
