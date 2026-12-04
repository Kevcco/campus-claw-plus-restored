package mysqlstore

import (
	"context"
	"database/sql"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"strings"
	"time"
)

const publishedImageJoin = " LEFT JOIN document_ocr_heads h ON h.document_id=d.id AND h.class_id=d.class_id LEFT JOIN document_ocr_revisions r ON r.document_id=h.document_id AND r.class_id=h.class_id AND r.revision=h.published_revision AND r.original_version=1 AND r.kind='review' AND r.revision>=2 AND h.published_revision<=h.latest_revision"

func publishedImageVisible(ctx context.Context, q documentQuery, class, id string) error {
	var revision int
	var body string
	var pages []byte
	e := q.QueryRowContext(ctx, "SELECT r.revision,r.body,r.pages FROM documents d"+publishedImageJoin+" WHERE d.id=? AND d.class_id=? AND r.revision IS NOT NULL", id, class).Scan(&revision, &body, &pages)
	if errors.Is(e, sql.ErrNoRows) {
		return identity.ErrNotFound
	}
	if e != nil {
		return documentError(ctx, e)
	}
	if !ocrreview.ValidPublishedContent(revision, body, pages) {
		return identity.ErrNotFound
	}
	return nil
}

type documentExtraScan struct {
	row   interface{ Scan(...any) error }
	extra []any
}

func (r documentExtraScan) Scan(dest ...any) error { return r.row.Scan(append(dest, r.extra...)...) }

// Stream and validate published candidates before computing pagination. Both
// metadata and count observe the same repeatable-read snapshot, including when
// a teacher publishes/unpublishes concurrently. Invalid candidates stay private.
func (s *Store) listPublishedImageDocuments(ctx context.Context, p identity.Principal, page, size int) (out documents.Page, err error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out = documents.Page{Items: []documents.Document{}, Page: page, PageSize: size}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if e != nil {
		return out, documentError(ctx, e)
	}
	defer tx.Rollback()
	columns := "d." + strings.ReplaceAll(documentColumns, ",", ",d.")
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+",r.revision,r.body,r.pages FROM documents d"+publishedImageJoin+" WHERE d.class_id=? AND (d.status='ready' OR (d.status='needs_ocr' AND d.format IN ('pdf','png','jpeg') AND r.revision IS NOT NULL)) ORDER BY d.id DESC", p.ClassID)
	if e != nil {
		return out, documentError(ctx, e)
	}
	offset := (int64(page) - 1) * int64(size)
	for rows.Next() {
		var revision sql.NullInt64
		var body sql.NullString
		var pages []byte
		d, e := documentScan(documentExtraScan{rows, []any{&revision, &body, &pages}}, true)
		if e != nil {
			rows.Close()
			return documents.Page{}, documentError(ctx, e)
		}
		if d.Status != "ready" && (!revision.Valid || !body.Valid || !ocrreview.ValidPublishedContent(int(revision.Int64), body.String, pages)) {
			continue
		}
		if out.Total >= offset && len(out.Items) < size {
			out.Items = append(out.Items, d)
		}
		out.Total++
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return documents.Page{}, documentError(ctx, e)
	}
	if s.DocumentHook != nil {
		if e = s.DocumentHook("list-count"); e != nil {
			return documents.Page{}, documentError(ctx, e)
		}
	}
	if e = tx.Commit(); e != nil {
		return documents.Page{}, documentError(ctx, e)
	}
	return out, nil
}
