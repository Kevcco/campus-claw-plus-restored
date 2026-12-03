package classscope

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"strconv"
	"strings"
)

// DocumentBody only returns the current ready text or teacher-published OCR.
func DocumentBody(ctx context.Context, tx *sql.Tx, class, id string) (name, body, version string, e error) {
	var state, revision string
	var text sql.NullString
	e = tx.QueryRowContext(ctx, `SELECT title,status,body,CAST(version AS CHAR) FROM documents WHERE id=? AND class_id=? FOR SHARE`, id, class).Scan(&name, &state, &text, &revision)
	if errors.Is(e, sql.ErrNoRows) {
		e = identity.ErrNotFound
	}
	if e != nil {
		return
	}
	if state == "ready" && text.Valid {
		body = text.String
	} else if state == "needs_ocr" {
		var rev int
		var pages []byte
		e = tx.QueryRowContext(ctx, `SELECT r.revision,r.body,r.pages FROM document_ocr_heads h JOIN document_ocr_revisions r ON r.document_id=h.document_id AND r.class_id=h.class_id AND r.revision=h.published_revision WHERE h.document_id=? AND h.class_id=? AND r.original_version=1 AND r.kind='review' AND r.revision>=2 AND h.published_revision<=h.latest_revision FOR SHARE`, id, class).Scan(&rev, &body, &pages)
		if errors.Is(e, sql.ErrNoRows) {
			e = identity.ErrNotFound
		}
		if e == nil && !ocrreview.ValidPublishedContent(rev, body, pages) {
			e = identity.ErrNotFound
		}
		if e != nil {
			return
		}
		revision += "/ocr/" + strconv.Itoa(rev)
	} else {
		e = identity.ErrNotFound
		return
	}
	sum := sha256.Sum256([]byte(name + "\x00" + revision + "\x00" + body))
	version = hex.EncodeToString(sum[:])
	return
}
func DocumentExcerpt(id, name, body, version, question string) DocumentSource {
	chars := []rune(body)
	start := 0
	if n := strings.Index(body, question); n >= 0 {
		start = len([]rune(body[:n])) - 100
		if start < 0 {
			start = 0
		}
	}
	end := start + 350
	if end > len(chars) {
		end = len(chars)
	}
	return DocumentSource{ID: id, Name: name, Version: version, Text: string(chars[start:end]), Start: start, End: end}
}
func CheckDocument(ctx context.Context, tx *sql.Tx, class string, s DocumentSource) error {
	name, body, version, e := DocumentBody(ctx, tx, class, s.ID)
	if e != nil {
		return e
	}
	chars := []rune(body)
	if s.Name != name || s.Version != version || s.Start < 0 || s.End < s.Start || s.End > len(chars) || string(chars[s.Start:s.End]) != s.Text {
		return identity.ErrConflict
	}
	return nil
}
