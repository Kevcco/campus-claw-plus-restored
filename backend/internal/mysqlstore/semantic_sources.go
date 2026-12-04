package mysqlstore

import (
	"context"
	"database/sql"
	"errors"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

// SemanticSnapshot is only used by explicit schema9 composition. The fresh
// identity check precedes any class source read. No vector payload, client
// class ID or external model request participates in this transaction.
func (s *Store) SemanticSnapshot(ctx context.Context, p identity.Principal) (semantic.Snapshot, error) {
	var out semantic.Snapshot
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		var err error
		out, err = semanticSources(ctx, tx, p)
		return err
	})
	if err != nil {
		return semantic.Snapshot{}, err
	}
	return out, nil
}

// VerifySemanticSources must run after model/ranking work. It reads the full
// manifest again, not just the selected chunks, so additions and changed
// published heads invalidate an otherwise still-correct individual quote.
// Returned citations come exclusively from this fresh database snapshot.
func (s *Store) VerifySemanticSources(ctx context.Context, p identity.Principal, expected semantic.Snapshot, keys []string) ([]semantic.Citation, error) {
	out := []semantic.Citation{}
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		current, err := semanticSources(ctx, tx, p)
		if err != nil {
			return err
		}
		if expected.ClassID != p.ClassID || current.Epoch != expected.Epoch || current.Digest != expected.Digest {
			return identity.ErrUnavailable
		}
		byKey := make(map[string]semantic.Citation, len(current.Sources))
		for _, source := range current.Sources {
			byKey[source.Key] = source.Citation
		}
		seen := make(map[string]bool, len(keys))
		for _, key := range keys {
			citation, ok := byKey[key]
			if !ok || seen[key] {
				return identity.ErrUnavailable
			}
			seen[key] = true
			out = append(out, citation)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func semanticSources(ctx context.Context, tx *sql.Tx, p identity.Principal) (semantic.Snapshot, error) {
	// All source/epoch reads are consistent reads in the same RR snapshot.
	// Mixing a current locking epoch read with an older MVCC source snapshot
	// would incorrectly pair new epochs with old source manifests.
	var epoch uint64
	err := tx.QueryRowContext(ctx, "SELECT source_epoch FROM semantic_source_epochs WHERE class_id=?", p.ClassID).Scan(&epoch)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return semantic.Snapshot{}, documentError(ctx, err)
	}
	rows, err := tx.QueryContext(ctx, `SELECT d.id FROM documents d WHERE d.class_id=? AND
 (d.status='ready' OR EXISTS(SELECT 1 FROM document_ocr_heads h WHERE h.document_id=d.id AND h.class_id=d.class_id AND h.published_revision IS NOT NULL))
 ORDER BY d.id DESC`, p.ClassID)
	if err != nil {
		return semantic.Snapshot{}, documentError(ctx, err)
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return semantic.Snapshot{}, documentError(ctx, err)
	}
	sources := []semantic.Source{}
	for _, id := range ids {
		detail, e := visibleDocument(ctx, tx, p, id, true)
		if e != nil {
			return semantic.Snapshot{}, e
		}
		if detail.Document.Status == "ready" {
			parsed, e := semanticParsedSources(ctx, tx, p.ClassID, detail)
			if e != nil {
				return semantic.Snapshot{}, e
			}
			sources = append(sources, parsed...)
		}
		reviewed, e := semanticReviewedSources(ctx, tx, p.ClassID, detail)
		if e != nil {
			return semantic.Snapshot{}, e
		}
		sources = append(sources, reviewed...)
	}
	out, err := semantic.NewSnapshot(p.ClassID, epoch, sources)
	if err != nil {
		return semantic.Snapshot{}, identity.ErrUnavailable
	}
	return out, nil
}

func semanticParsedSources(ctx context.Context, tx *sql.Tx, class string, d documents.Detail) ([]semantic.Source, error) {
	rows, err := tx.QueryContext(ctx, `SELECT id,document_version,unit,ordinal,char_start,char_end,quote FROM document_chunks
 WHERE class_id=? AND document_id=? ORDER BY unit,ordinal,id`, class, d.Document.ID)
	if err != nil {
		return nil, documentError(ctx, err)
	}
	defer rows.Close()
	out := []semantic.Source{}
	// Enumerating expected positions also detects missing or extra chunks;
	// checking the present quotes alone would silently omit a damaged source.
	for _, loc := range d.Locations {
		ordinal := 0
		for start := loc.Start; start < loc.End; {
			ordinal++
			end := min(start+2000, loc.End)
			if !rows.Next() {
				if rows.Err() != nil {
					return nil, documentError(ctx, rows.Err())
				}
				return nil, identity.ErrUnavailable
			}
			c := documents.Citation{ID: d.Document.ID, Title: d.Document.Title, URL: "/api/v1/documents/" + d.Document.ID, Location: documents.Location{Kind: loc.Kind}}
			var storedOrdinal int
			if err = rows.Scan(&c.ChunkID, &c.Version, &c.Location.Unit, &storedOrdinal, &c.Location.Start, &c.Location.End, &c.Quote); err != nil {
				return nil, documentError(ctx, err)
			}
			if storedOrdinal != ordinal || c.Location.Unit != loc.Unit || c.Location.Start != start || c.Location.End != end || !documents.CheckCitation(c, d, storedOrdinal) {
				return nil, identity.ErrUnavailable
			}
			source, e := semantic.ParsedSource(c, storedOrdinal)
			if e != nil {
				return nil, identity.ErrUnavailable
			}
			out = append(out, source)
			if end == loc.End {
				break
			}
			start = end - 200
		}
	}
	if rows.Next() {
		return nil, identity.ErrUnavailable
	}
	return out, documentError(ctx, rows.Err())
}

func semanticReviewedSources(ctx context.Context, tx *sql.Tx, class string, d documents.Detail) ([]semantic.Source, error) {
	var revision, original int
	var kind, body string
	var pagesRaw []byte
	err := tx.QueryRowContext(ctx, `SELECT r.revision,r.original_version,r.kind,r.body,r.pages FROM document_ocr_heads h
 JOIN document_ocr_revisions r ON r.document_id=h.document_id AND r.class_id=h.class_id AND r.revision=h.published_revision
 WHERE h.document_id=? AND h.class_id=? AND h.published_revision IS NOT NULL`, d.Document.ID, class).Scan(&revision, &original, &kind, &body, &pagesRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return []semantic.Source{}, nil
	}
	if err != nil {
		return nil, documentError(ctx, err)
	}
	if original != d.Document.Version || kind != "review" || d.Document.Format == "docx" || d.Document.Status != "needs_ocr" && d.Document.Status != "ready" || !ocrreview.ValidPublishedContent(revision, body, pagesRaw) {
		return nil, identity.ErrUnavailable
	}
	var pages []ocrreview.Page
	if strictjson.Decode(pagesRaw, &pages) != nil {
		return nil, identity.ErrUnavailable
	}
	rows, err := tx.QueryContext(ctx, `SELECT ordinal,page,char_start,char_end,quote FROM document_ocr_chunks
 WHERE document_id=? AND class_id=? AND revision=? ORDER BY ordinal`, d.Document.ID, class, revision)
	if err != nil {
		return nil, documentError(ctx, err)
	}
	defer rows.Close()
	out := []semantic.Source{}
	offset, ordinal := 0, 0
	for i, page := range pages {
		if i > 0 {
			offset += 2
		}
		runes := []rune(page.Text)
		for start := 0; start < len(runes); start += ocrreview.ChunkSize - ocrreview.MaxQuery + 1 {
			ordinal++
			end := min(start+ocrreview.ChunkSize, len(runes))
			if !rows.Next() {
				if rows.Err() != nil {
					return nil, documentError(ctx, rows.Err())
				}
				return nil, identity.ErrUnavailable
			}
			c := semantic.OCRCitation{DocumentID: d.Document.ID, Title: d.Document.Title, Revision: revision, URL: "/api/v1/documents/" + d.Document.ID + "/ocr-revisions/" + strconv.Itoa(revision)}
			var storedOrdinal int
			if err = rows.Scan(&storedOrdinal, &c.Page, &c.Start, &c.End, &c.Quote); err != nil {
				return nil, documentError(ctx, err)
			}
			if storedOrdinal != ordinal || c.Page != page.Page || c.Start != offset+start || c.End != offset+end || c.Quote != string(runes[start:end]) {
				return nil, identity.ErrUnavailable
			}
			source, e := semantic.ReviewedSource(c, ordinal)
			if e != nil {
				return nil, identity.ErrUnavailable
			}
			out = append(out, source)
			if end == len(runes) {
				break
			}
		}
		offset += len(runes)
	}
	if rows.Next() {
		return nil, identity.ErrUnavailable
	}
	return out, documentError(ctx, rows.Err())
}
