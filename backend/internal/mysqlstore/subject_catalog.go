package mysqlstore

import (
	"context"
	"database/sql"
	"sort"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
)

const subjectPageSize = 20

type SubjectGroup struct {
	Subject string `json:"subject"`
	Total   int    `json:"total"`
}

type SubjectItem struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Title       string `json:"title"`
	Subject     string `json:"subject"`
	CreatedAt   string `json:"created_at"`
	Format      string `json:"format,omitempty"`
	Status      string `json:"status,omitempty"`
	Description string `json:"description,omitempty"`
	Deadline    string `json:"deadline,omitempty"`
}

func (s *Store) SubjectCatalog(ctx context.Context, p identity.Principal, catalog, subject string, page int) (any, error) {
	out := assignments.Page[SubjectItem]{Items: []SubjectItem{}, Page: page, PageSize: subjectPageSize}
	counts := make(map[string]int)
	err := s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		query, args, err := s.subjectRows(ctx, tx, p, catalog, page > 0)
		if err != nil {
			return materialError(ctx, err)
		}
		if page > 0 {
			query = "SELECT * FROM (" + query + ") visible WHERE subject=? ORDER BY created_at DESC,id DESC,kind"
			args = append(args, subject)
		}
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return materialError(ctx, err)
		}
		defer rows.Close()
		offset := int64(page-1) * subjectPageSize
		for rows.Next() {
			var item SubjectItem
			var created time.Time
			var deadline sql.NullTime
			var revision sql.NullInt64
			var body sql.NullString
			var pages []byte
			if err = rows.Scan(&item.ID, &item.Kind, &item.Title, &item.Subject, &created, &item.Format,
				&item.Status, &item.Description, &deadline, &revision, &body, &pages); err != nil {
				return materialError(ctx, err)
			}
			if p.Role == "student" && item.Kind == "document" && item.Status != "ready" {
				if !revision.Valid || !body.Valid || !ocrreview.ValidPublishedContent(int(revision.Int64), body.String, pages) {
					continue
				}
				item.Status = "ready"
			}
			if page == 0 {
				counts[item.Subject]++
				continue
			}
			if int64(out.Total) >= offset && len(out.Items) < subjectPageSize {
				item.CreatedAt = created.UTC().Format(assignments.Timestamp)
				if deadline.Valid {
					item.Deadline = deadline.Time.UTC().Format(assignments.Timestamp)
				}
				out.Items = append(out.Items, item)
			}
			out.Total++
		}
		return materialError(ctx, rows.Err())
	})
	if err != nil {
		return nil, err
	}
	if page > 0 {
		return out, nil
	}
	groups := make([]SubjectGroup, 0, len(counts))
	for name, total := range counts {
		groups = append(groups, SubjectGroup{name, total})
	}
	sort.Slice(groups, func(i, j int) bool {
		return groups[i].Subject != "" && (groups[j].Subject == "" || groups[i].Subject < groups[j].Subject)
	})
	return struct {
		Groups []SubjectGroup `json:"groups"`
	}{groups}, nil
}

func (s *Store) subjectRows(ctx context.Context, tx *sql.Tx, p identity.Principal, catalog string, includeDescription bool) (string, []any, error) {
	if catalog == "assignments" {
		where, args, err := assignmentaccess.CompatibleScope(ctx, tx, p)
		desc := "''"
		if includeDescription {
			desc = "a.description"
		}
		return `SELECT a.id,'assignment' AS kind,a.title,COALESCE(l.subject,'') AS subject,a.created_at,
			'' AS format,'' AS status,` + desc + ` AS description,a.deadline,
			NULL AS revision,NULL AS body,NULL AS pages FROM assignments a
			LEFT JOIN learning_assignment_subjects l ON l.assignment_id=a.id AND l.class_id=a.class_id
			WHERE ` + where, args, err
	}

	textWhere, documentWhere := " AND m.index_status<>'deleted'", ""
	ocrJoin, ocrFields := "", "NULL,NULL,NULL"
	if p.Role == "student" {
		textWhere = " AND m.index_status='ready'"
		documentWhere = " AND d.status='ready'"
		if s.ImageOriginals {
			ocrJoin = publishedImageJoin
			ocrFields = "r.revision,r.body,r.pages"
			documentWhere = " AND (d.status='ready' OR (d.status='needs_ocr' AND d.format IN ('pdf','png','jpeg') AND r.revision IS NOT NULL))"
		}
	}
	return `SELECT m.id,'text' AS kind,m.title,COALESCE(l.subject,'') AS subject,m.created_at,
		'txt' AS format,m.index_status AS status,'' AS description,NULL AS deadline,
		NULL AS revision,NULL AS body,NULL AS pages FROM materials m
		LEFT JOIN learning_material_subjects l ON l.class_id=m.class_id AND l.kind='text' AND l.resource_id=m.id
		WHERE m.class_id=?` + textWhere + `
		UNION ALL SELECT d.id,'document',d.title,COALESCE(l.subject,''),d.created_at,
		d.format,d.status,'',NULL,` + ocrFields + ` FROM documents d
		LEFT JOIN learning_material_subjects l ON l.class_id=d.class_id AND l.kind='document' AND l.resource_id=d.id` +
		ocrJoin + " WHERE d.class_id=?" + documentWhere, []any{p.ClassID, p.ClassID}, nil
}

func (s *Store) SetMaterialSubject(ctx context.Context, p identity.Principal, kind, id, previous, subject string) error {
	if p.Role != "teacher" {
		return identity.ErrForbidden
	}
	resource := "SELECT id FROM materials WHERE id=? AND class_id=? AND index_status<>'deleted' FOR UPDATE"
	if kind == "document" {
		resource = "SELECT id FROM documents WHERE id=? AND class_id=? FOR UPDATE"
	}
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var resourceID string
		if err := tx.QueryRowContext(ctx, resource, id, p.ClassID).Scan(&resourceID); err != nil {
			return materialError(ctx, err)
		}
		var actual string
		err := tx.QueryRowContext(ctx, `SELECT subject FROM learning_material_subjects
			WHERE class_id=? AND kind=? AND resource_id=?`, p.ClassID, kind, resourceID).Scan(&actual)
		if err != nil && err != sql.ErrNoRows {
			return materialError(ctx, err)
		}
		if actual == subject {
			return nil
		}
		if actual != previous {
			return identity.ErrConflict
		}
		if subject == "" {
			_, err = tx.ExecContext(ctx, "DELETE FROM learning_material_subjects WHERE class_id=? AND kind=? AND resource_id=?", p.ClassID, kind, resourceID)
		} else {
			_, err = tx.ExecContext(ctx, `INSERT INTO learning_material_subjects(class_id,kind,resource_id,subject)
				VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE subject=?`, p.ClassID, kind, resourceID, subject, subject)
		}
		return materialError(ctx, err)
	})
}
