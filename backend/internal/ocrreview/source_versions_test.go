package ocrreview

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestSourceEngineVersionsPreserveLegacyBytesAndClosedValidation(t *testing.T) {
	for _, engine := range []string{"tesseract-5.5.4-fast-8741641", "tesseract-5.5.4-fast-8741641-osd6-script"} {
		raw := []byte(strings.Replace(validSource, "tesseract-5.5.4-fast-8741641", engine, 1))
		before := append([]byte(nil), raw...)
		source, pages, err := DecodeSource(raw)
		if err != nil || source.Engine != engine || len(pages) != 1 || pages[0].Text != "课程😀" || !bytes.Equal(raw, before) {
			t.Fatalf("versioned source rejected or changed: %s %v", engine, err)
		}
		for _, bad := range []string{strings.Replace(string(raw), engine, engine+"-unknown", 1), strings.Replace(string(raw), `"char_end":3`, `"char_end":4`, 1), strings.Replace(string(raw), `"text":"课程😀"`, `"text":"错误原文"`, 1)} {
			if _, _, err := DecodeSource([]byte(bad)); err == nil {
				t.Fatal("unknown engine or invalid offsets accepted")
			}
		}
	}
}

func TestSelectedRealHTTPMixedSnapshotsKeepPageSourcesAndOffsets(t *testing.T) {
	for _, name := range []string{"mixed.pdf", "text-only.pdf"} {
		raw, err := os.ReadFile("testdata/selected-" + name + ".response.json")
		if err != nil {
			t.Fatal(err)
		}
		source, pages, err := DecodeSource(raw)
		if err != nil {
			t.Fatalf("real HTTP source %s: %v", name, err)
		}
		if pages[0].Text != "Text layer must survive exactly: Campus 2026." || source.Pages[0].Source != "text_layer" {
			t.Fatal("text layer changed")
		}
		if name == "mixed.pdf" && (len(pages) != 3 || source.Pages[1].Source != "ocr" || source.Pages[2].Source != "text_layer" || pages[2].Text != "Final text page preserves punctuation: A+B=3.") {
			t.Fatal("mixed page provenance changed")
		}
	}
}

func TestMixedTextLayerRequiresSelectedEngineAndNoInventedWords(t *testing.T) {
	var source Source
	if err := json.Unmarshal([]byte(validSource), &source); err != nil {
		t.Fatal(err)
	}
	source.Engine = "tesseract-5.5.4-fast-8741641-osd6-script"
	source.Pages[0].Source = "text_layer"
	source.Pages[0].Words = []SourceWord{}
	check := func(valid bool) {
		raw, err := json.Marshal(source)
		if err != nil {
			t.Fatal(err)
		}
		_, pages, err := DecodeSource(raw)
		if (err == nil) != valid {
			t.Fatalf("mixed source valid=%v: %v", valid, err)
		}
		if valid && pages[0].Text != "课程😀" {
			t.Fatal("text layer changed")
		}
	}
	check(true)
	source.Engine = "tesseract-5.5.4-fast-8741641"
	check(false)
	source.Engine = "tesseract-5.5.4-fast-8741641-osd6-script"
	*source.Pages[0].Rotation = 90
	check(false)
	*source.Pages[0].Rotation = 0
	source.Pages[0].Words = nil
	check(false)
	source.Pages[0].Words = []SourceWord{}
	source.Pages[0].Source = "ocr"
	check(false)
}
