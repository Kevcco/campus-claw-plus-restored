package httpserver

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func docxLinkFixture(t *testing.T, rels string, extra bool) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for _, part := range []struct{ name, body string }{{"word/document.xml", "<document>Visible link text</document>"}, {"word/_rels/document.xml.rels", rels}} {
		f, e := w.Create(part.name)
		if e != nil {
			t.Fatal(e)
		}
		_, _ = f.Write([]byte(part.body))
	}
	if extra {
		f, _ := w.Create("bomb.txt")
		_, _ = f.Write(bytes.Repeat([]byte("a"), 20000))
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}

func TestAssignmentDOCXLinksOnly(t *testing.T) {
	raw := `<Relationships xmlns="` + packageRelationships + `"><Relationship Id="h" Type="` + hyperlinkRelationship + `" TargetMode="External" Target="https://example.invalid/never-fetch"/><Relationship Id="image" Type="image" TargetMode="External" Target="https://example.invalid/image"/></Relationships>`
	original := docxLinkFixture(t, raw, false)
	snapshot := bytes.Clone(original)
	normalized, e := assignmentDOCX(original)
	if e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(snapshot, original) {
		t.Fatal("original mutated")
	}
	z, e := zip.NewReader(bytes.NewReader(normalized), int64(len(normalized)))
	if e != nil {
		t.Fatal(e)
	}
	for _, f := range z.File {
		r, _ := f.Open()
		body, _ := io.ReadAll(r)
		_ = r.Close()
		if f.Name == "word/document.xml" && string(body) != "<document>Visible link text</document>" {
			t.Fatal("body changed")
		}
		if strings.HasSuffix(f.Name, ".rels") && (bytes.Contains(body, []byte("never-fetch")) || !bytes.Contains(body, []byte("https://example.invalid/image"))) {
			t.Fatal("hyperlink not removed or unsafe external relationship bypassed")
		}
	}
}

func TestAssignmentDOCXRetainsSecurityBounds(t *testing.T) {
	base := `<Relationships xmlns="` + packageRelationships + `"></Relationships>`
	for _, input := range [][]byte{[]byte("broken"), docxLinkFixture(t, base, true), docxLinkFixture(t, `<!DOCTYPE x [<!ENTITY x SYSTEM "file:///secret">]>`+base, false), docxLinkFixture(t, strings.Replace(base, "</Relationships>", "<Unknown/></Relationships>", 1), false)} {
		if _, e := assignmentDOCX(input); e == nil {
			t.Fatal("invalid package accepted")
		}
	}
	for _, target := range []string{"file:///secret", "javascript:alert(1)", "//example.invalid/file"} {
		raw := `<Relationships xmlns="` + packageRelationships + `"><Relationship Id="h" Type="` + hyperlinkRelationship + `" TargetMode="External" Target="` + target + `"/></Relationships>`
		input := docxLinkFixture(t, raw, false)
		got, e := assignmentDOCX(input)
		if e != nil || !bytes.Equal(got, input) {
			t.Fatal("unsafe link was rewritten past default rejection")
		}
	}
}

func TestAssignmentLocalDOCX(t *testing.T) {
	dir := os.Getenv("ASSIGNMENT_DOCX_FIXTURE")
	if dir == "" {
		t.Skip("private local reproduction")
	}
	raw, e := os.ReadFile(filepath.Join(dir, "original.docx"))
	if e != nil {
		t.Fatal(e)
	}
	prepared, e := assignmentDOCX(raw)
	if e != nil {
		t.Fatal(e)
	}
	if bytes.Equal(prepared, raw) {
		t.Fatal("expected hyperlink compatibility path")
	}
	if e = os.WriteFile(filepath.Join(dir, "parsing-copy.docx"), prepared, 0600); e != nil {
		t.Fatal(e)
	}
}
