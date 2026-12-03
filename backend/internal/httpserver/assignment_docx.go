package httpserver

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"net/url"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

const packageRelationships = "http://schemas.openxmlformats.org/package/2006/relationships"
const hyperlinkRelationship = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink"

type assignmentRelationship struct {
	ID     string `xml:"Id,attr"`
	Type   string `xml:"Type,attr"`
	Target string `xml:"Target,attr"`
	Mode   string `xml:"TargetMode,attr,omitempty"`
}

// Strip only passive hyperlink relationships from a bounded parsing copy.
// This never fetches a URL and never changes the stored original or the body.
func assignmentDOCX(data []byte) ([]byte, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil || len(z.File) > 2000 {
		return nil, identity.ErrInvalid
	}
	const expandedLimit = 32 << 20
	seen := map[string]bool{}
	var expanded, compressed uint64
	var replacement []byte
	const relPart = "word/_rels/document.xml.rels"
	for _, f := range z.File {
		name := f.Name
		if name == "" || seen[name] || strings.ContainsAny(name, "\\:\x00") || strings.HasPrefix(name, "/") {
			return nil, identity.ErrInvalid
		}
		for _, part := range strings.Split(name, "/") {
			if part == ".." {
				return nil, identity.ErrInvalid
			}
		}
		seen[name] = true
		lower := strings.ToLower(name)
		if f.Flags&1 != 0 || (f.Method != zip.Store && f.Method != zip.Deflate) || strings.HasSuffix(lower, ".bin") || strings.HasSuffix(lower, ".docm") || strings.Contains(lower, "vbaproject") {
			return nil, identity.ErrInvalid
		}
		if f.UncompressedSize64 > expandedLimit || f.CompressedSize64 > uint64(len(data)) || f.UncompressedSize64 > max(uint64(1), f.CompressedSize64)*100 {
			return nil, identity.ErrInvalid
		}
		expanded += f.UncompressedSize64
		compressed += f.CompressedSize64
		if expanded > expandedLimit || expanded > max(uint64(1), compressed)*100 {
			return nil, identity.ErrInvalid
		}
		reader, e := f.Open()
		if e != nil {
			return nil, identity.ErrInvalid
		}
		raw, e := io.ReadAll(io.LimitReader(reader, expandedLimit+1))
		closeErr := reader.Close()
		if e != nil || closeErr != nil || len(raw) > expandedLimit || uint64(len(raw)) != f.UncompressedSize64 {
			return nil, identity.ErrInvalid
		}
		if name == relPart {
			replacement, e = assignmentHyperlinks(raw)
			if e != nil {
				return nil, e
			}
		}
	}
	if replacement == nil {
		return data, nil
	}
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	for _, f := range z.File {
		if f.Name == relPart {
			entry, e := w.CreateHeader(&zip.FileHeader{Name: relPart, Method: zip.Deflate})
			if e != nil {
				return nil, identity.ErrInvalid
			}
			if _, e = entry.Write(replacement); e != nil {
				return nil, identity.ErrInvalid
			}
		} else if e := w.Copy(f); e != nil {
			return nil, identity.ErrInvalid
		}
	}
	if w.Close() != nil || out.Len() > 10<<20 {
		return nil, identity.ErrInvalid
	}
	return out.Bytes(), nil
}

func assignmentHyperlinks(raw []byte) ([]byte, error) {
	// Reject declarations/entities and unknown XML structure instead of silently
	// discarding it while reserializing. XML decoding does not resolve entities.
	d := xml.NewDecoder(bytes.NewReader(raw))
	depth := 0
	roots := 0
	for {
		t, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, identity.ErrInvalid
		}
		switch v := t.(type) {
		case xml.Directive:
			return nil, identity.ErrInvalid
		case xml.StartElement:
			depth++
			if depth == 1 {
				roots++
			}
			if v.Name.Space != packageRelationships || (depth == 1 && v.Name.Local != "Relationships") || (depth == 2 && v.Name.Local != "Relationship") || depth > 2 {
				return nil, identity.ErrInvalid
			}
			for _, a := range v.Attr {
				if a.Name.Local == "xmlns" || a.Name.Space == "xmlns" {
					continue
				}
				if depth != 2 || a.Name.Space != "" || (a.Name.Local != "Id" && a.Name.Local != "Type" && a.Name.Local != "Target" && a.Name.Local != "TargetMode") {
					return nil, identity.ErrInvalid
				}
			}
		case xml.EndElement:
			depth--
		case xml.CharData:
			if strings.TrimSpace(string(v)) != "" {
				return nil, identity.ErrInvalid
			}
		}
	}
	if roots != 1 || depth != 0 {
		return nil, identity.ErrInvalid
	}
	var rels struct {
		XMLName xml.Name                 `xml:"http://schemas.openxmlformats.org/package/2006/relationships Relationships"`
		Items   []assignmentRelationship `xml:"Relationship"`
	}
	if xml.Unmarshal(raw, &rels) != nil {
		return nil, identity.ErrInvalid
	}
	kept := make([]assignmentRelationship, 0, len(rels.Items))
	changed := false
	for _, r := range rels.Items {
		u, e := url.Parse(r.Target)
		web := e == nil && ((u.Scheme == "http" || u.Scheme == "https") && u.Host != "" || u.Scheme == "mailto" && u.Opaque != "")
		if r.Type == hyperlinkRelationship && r.Mode == "External" && web {
			changed = true
			continue
		}
		kept = append(kept, r)
	}
	if !changed {
		return nil, nil
	}
	rels.Items = kept
	return xml.Marshal(rels)
}
