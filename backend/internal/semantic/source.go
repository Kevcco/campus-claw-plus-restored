package semantic

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

// OCRCitation is the published-review citation domain value. Neither this
// value nor a vector payload grants access to its document.
type OCRCitation struct {
	DocumentID string `json:"document_id"`
	Title      string `json:"title"`
	Revision   int    `json:"revision"`
	Page       int    `json:"page"`
	Start      int    `json:"char_start"`
	End        int    `json:"char_end"`
	Quote      string `json:"quote"`
	URL        string `json:"url"`
}

type Citation struct {
	Parsed *documents.Citation
	OCR    *OCRCitation
}

func (c Citation) MarshalJSON() ([]byte, error) {
	if (c.Parsed == nil) == (c.OCR == nil) {
		return nil, ErrInvalidSource
	}
	if c.Parsed != nil {
		return json.Marshal(c.Parsed)
	}
	return json.Marshal(c.OCR)
}

type Source struct {
	Key         string   `json:"source_key"`
	Citation    Citation `json:"citation"`
	QuoteDigest string   `json:"quote_sha256"`
	InputDigest string   `json:"input_sha256"`
	Ordinal     int      `json:"-"`
}

func (s Source) Text() (title, quote string) {
	if s.Citation.Parsed != nil {
		return s.Citation.Parsed.Title, s.Citation.Parsed.Quote
	}
	if s.Citation.OCR != nil {
		return s.Citation.OCR.Title, s.Citation.OCR.Quote
	}
	return "", ""
}

func (s Source) Input() string { title, quote := s.Text(); return title + "\n" + quote }

func hashText(value string) string {
	h := sha256.Sum256([]byte(value))
	return hex.EncodeToString(h[:])
}

// canonicalJSON implements the frozen manifest encoding, including Unicode
// U+2028/U+2029 as literal UTF-8 rather than JavaScript string escapes. A
// UseNumber decode preserves integers before recursively sorting object keys.
func canonicalJSON(value any) ([]byte, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	var data any
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if err = d.Decode(&data); err != nil {
		return nil, err
	}
	var out bytes.Buffer
	writeCanonical(&out, data)
	return out.Bytes(), nil
}

func writeJSONString(out *bytes.Buffer, value string) {
	out.WriteByte('"')
	for _, r := range value {
		switch r {
		case '"', '\\':
			out.WriteByte('\\')
			out.WriteRune(r)
		case '\b':
			out.WriteString(`\b`)
		case '\f':
			out.WriteString(`\f`)
		case '\n':
			out.WriteString(`\n`)
		case '\r':
			out.WriteString(`\r`)
		case '\t':
			out.WriteString(`\t`)
		default:
			if r < 32 {
				out.WriteString(`\u00`)
				out.WriteByte("0123456789abcdef"[r>>4])
				out.WriteByte("0123456789abcdef"[r&15])
			} else {
				out.WriteRune(r)
			}
		}
	}
	out.WriteByte('"')
}

func writeCanonical(out *bytes.Buffer, value any) {
	switch v := value.(type) {
	case nil:
		out.WriteString("null")
	case bool:
		out.WriteString(strconv.FormatBool(v))
	case json.Number:
		out.WriteString(string(v))
	case string:
		writeJSONString(out, v)
	case []any:
		out.WriteByte('[')
		for i, item := range v {
			if i > 0 {
				out.WriteByte(',')
			}
			writeCanonical(out, item)
		}
		out.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		out.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				out.WriteByte(',')
			}
			writeJSONString(out, k)
			out.WriteByte(':')
			writeCanonical(out, v[k])
		}
		out.WriteByte('}')
	}
}

func sourceKey(value any) string {
	raw, err := canonicalJSON(value)
	if err != nil {
		return ""
	}
	return hashText(string(raw))
}

func validQuote(title, quote string, start, end, max int) bool {
	if !materials.Text(title, 1, 200) || title != strings.TrimSpace(title) || !utf8.ValidString(quote) || start < 0 || end <= start || end > 2097152 || utf8.RuneCountInString(quote) != end-start || end-start > max {
		return false
	}
	for _, r := range quote {
		if unicode.IsControl(r) && r != '\n' && r != '\t' {
			return false
		}
	}
	return true
}

func ParsedSource(c documents.Citation, ordinal int) (Source, error) {
	if !materials.ValidID(c.ID) || !materials.ValidID(c.ChunkID) || c.Version != 1 || ordinal < 1 || c.URL != "/api/v1/documents/"+c.ID || c.Location.Unit < 1 || c.Location.Unit > 20000 || !validQuote(c.Title, c.Quote, c.Location.Start, c.Location.End, 2000) {
		return Source{}, ErrInvalidSource
	}
	switch c.Location.Kind {
	case "pdf_page", "docx_paragraph", "docx_table_cell":
	default:
		return Source{}, ErrInvalidSource
	}
	s := Source{Citation: Citation{Parsed: &c}, Ordinal: ordinal}
	s.Key = sourceKey([]any{"parsed", c.ID, c.Version, c.ChunkID})
	s.QuoteDigest = hashText(c.Quote)
	s.InputDigest = hashText(s.Input())
	return s, nil
}

func ReviewedSource(c OCRCitation, ordinal int) (Source, error) {
	if !materials.ValidID(c.DocumentID) || c.Revision < 2 || c.Revision > 2147483647 || ordinal < 1 || c.Page < 1 || c.Page > 100 || c.URL != "/api/v1/documents/"+c.DocumentID+"/ocr-revisions/"+strconv.Itoa(c.Revision) || !validQuote(c.Title, c.Quote, c.Start, c.End, 4096) {
		return Source{}, ErrInvalidSource
	}
	s := Source{Citation: Citation{OCR: &c}, Ordinal: ordinal}
	s.Key = sourceKey([]any{"ocr", c.DocumentID, c.Revision, c.Page, c.Start, c.End})
	s.QuoteDigest = hashText(c.Quote)
	s.InputDigest = hashText(s.Input())
	return s, nil
}

type Manifest struct {
	ClassID           string   `json:"class_id"`
	ProfileID         string   `json:"profile_id"`
	RetrievalPolicyID string   `json:"retrieval_policy_id"`
	SourceEpoch       string   `json:"source_epoch"`
	Sources           []Source `json:"sources"`
}

type Snapshot struct {
	ClassID  string
	Epoch    uint64
	Digest   string
	Manifest []byte
	Sources  []Source // Ranking order; manifest order is instead source_key.
}

func NewSnapshot(class string, epoch uint64, sources []Source) (Snapshot, error) {
	if !materials.ValidID(class) {
		return Snapshot{}, ErrInvalidSource
	}
	ordered := append([]Source{}, sources...)
	for i, s := range ordered {
		var clean Source
		var err error
		if (s.Citation.Parsed == nil) == (s.Citation.OCR == nil) {
			return Snapshot{}, ErrInvalidSource
		}
		if s.Citation.Parsed != nil {
			clean, err = ParsedSource(*s.Citation.Parsed, s.Ordinal)
		} else {
			clean, err = ReviewedSource(*s.Citation.OCR, s.Ordinal)
		}
		if err != nil || clean.Key != s.Key || clean.InputDigest != s.InputDigest || clean.QuoteDigest != s.QuoteDigest {
			return Snapshot{}, ErrInvalidSource
		}
		ordered[i] = clean
	}
	sort.Slice(ordered, func(i, j int) bool {
		a, b := ordered[i], ordered[j]
		aid, bid := a.documentID(), b.documentID()
		if aid != bid {
			return len(aid) > len(bid) || (len(aid) == len(bid) && aid > bid)
		}
		if (a.Citation.Parsed != nil) != (b.Citation.Parsed != nil) {
			return a.Citation.Parsed != nil
		}
		if a.unit() != b.unit() {
			return a.unit() < b.unit()
		}
		if a.Ordinal != b.Ordinal {
			return a.Ordinal < b.Ordinal
		}
		return a.Key < b.Key
	})
	manifestSources := append([]Source{}, ordered...)
	sort.Slice(manifestSources, func(i, j int) bool { return manifestSources[i].Key < manifestSources[j].Key })
	for i, s := range manifestSources {
		if s.Key == "" || i > 0 && s.Key == manifestSources[i-1].Key {
			return Snapshot{}, ErrInvalidSource
		}
	}
	raw, err := canonicalJSON(Manifest{class, ProfileID, RetrievalPolicyID, strconv.FormatUint(epoch, 10), manifestSources})
	if err != nil {
		return Snapshot{}, ErrInvalidSource
	}
	return Snapshot{class, epoch, hashText(string(raw)), raw, ordered}, nil
}

func (s Source) documentID() string {
	if s.Citation.Parsed != nil {
		return s.Citation.Parsed.ID
	}
	return s.Citation.OCR.DocumentID
}
func (s Source) unit() int {
	if s.Citation.Parsed != nil {
		return s.Citation.Parsed.Location.Unit
	}
	return s.Citation.OCR.Page
}

func GenerationID(snapshot Snapshot, nonce string) (string, error) {
	if !materials.ValidID(snapshot.ClassID) || !validKey(snapshot.Digest) || len(nonce) != 32 {
		return "", ErrInvalidSource
	}
	for _, r := range nonce {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f') {
			return "", ErrInvalidSource
		}
	}
	raw, err := canonicalJSON(map[string]string{"class_id": snapshot.ClassID, "profile_id": ProfileID, "source_digest": snapshot.Digest, "nonce": nonce})
	if err != nil {
		return "", ErrInvalidSource
	}
	return hashText(string(raw)), nil
}
