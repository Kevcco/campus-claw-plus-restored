package mysqlstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"strconv"
	"strings"
)

type CourseNode struct {
	ID      string `json:"id"`
	Parent  string `json:"parent_id"`
	Name    string `json:"name"`
	Version int    `json:"version"`
}
type CourseNodeEdit struct {
	Parent   string `json:"parent_id"`
	Name     string `json:"name"`
	Expected int    `json:"expected_version"`
}
type CourseLink struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Node    string `json:"node_id"`
	Version int    `json:"version"`
	Title   string `json:"title"`
}
type CourseLinkEdit struct {
	Node     string `json:"node_id"`
	Expected int    `json:"expected_version"`
}
type ContextPreset struct {
	ID      string                 `json:"id"`
	Name    string                 `json:"name"`
	Node    string                 `json:"node_id"`
	Sources []classscope.Reference `json:"sources"`
	Skills  []string               `json:"skill_ids"`
	Version int                    `json:"version"`
}
type ContextPresetEdit struct {
	Name     string                 `json:"name"`
	Node     string                 `json:"node_id"`
	Sources  []classscope.Reference `json:"sources"`
	Skills   []string               `json:"skill_ids"`
	Expected int                    `json:"expected_version"`
}

func courseNode(ctx context.Context, tx *sql.Tx, class, id string) (v CourseNode, e error) {
	e = tx.QueryRowContext(ctx, `SELECT id,COALESCE(parent_id,''),name,version FROM classroom_course_nodes WHERE id=? AND class_id=? AND active FOR SHARE`, id, class).Scan(&v.ID, &v.Parent, &v.Name, &v.Version)
	if e != nil {
		return v, materialError(ctx, e)
	}
	if v.Parent != "" {
		var n int
		e = tx.QueryRowContext(ctx, `SELECT 1 FROM classroom_course_nodes WHERE id=? AND class_id=? AND active AND parent_id IS NULL FOR SHARE`, v.Parent, class).Scan(&n)
	}
	return v, materialError(ctx, e)
}
func (s *Store) CourseNodes(ctx context.Context, p identity.Principal, before string) (out []CourseNode, e error) {
	out = []CourseNode{}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		rows, e := tx.QueryContext(ctx, `SELECT n.id,COALESCE(n.parent_id,''),n.name,n.version FROM classroom_course_nodes n LEFT JOIN classroom_course_nodes parent ON parent.id=n.parent_id AND parent.class_id=n.class_id WHERE n.class_id=? AND n.active AND (n.parent_id IS NULL OR parent.active) AND (?='0' OR n.id<?) ORDER BY n.id DESC LIMIT 20`, p.ClassID, before, before)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var v CourseNode
			if e = rows.Scan(&v.ID, &v.Parent, &v.Name, &v.Version); e != nil {
				return e
			}
			out = append(out, v)
		}
		return rows.Err()
	})
	return
}
func (s *Store) SaveCourseNode(ctx context.Context, p identity.Principal, id string, in CourseNodeEdit) (out CourseNode, e error) {
	if p.Role != "teacher" {
		return out, identity.ErrForbidden
	}
	if !materials.Text(in.Name, 1, 120) || strings.TrimSpace(in.Name) == "" || in.Expected < 0 || (in.Parent != "" && !materials.ValidID(in.Parent)) {
		return out, identity.ErrInvalid
	}
	e = s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		if in.Parent != "" {
			parent, e := courseNode(ctx, tx, p.ClassID, in.Parent)
			if e != nil {
				return e
			}
			if parent.Parent != "" {
				return identity.ErrInvalid
			}
		}
		if id == "" {
			if in.Expected != 0 {
				return identity.ErrConflict
			}
			r, e := tx.ExecContext(ctx, `INSERT INTO classroom_course_nodes(class_id,parent_id,name) VALUES(?,NULLIF(?,''),?)`, p.ClassID, in.Parent, in.Name)
			if e != nil {
				return e
			}
			n, e := r.LastInsertId()
			if e != nil {
				return e
			}
			id = strconv.FormatInt(n, 10)
		} else {
			v, e := courseNode(ctx, tx, p.ClassID, id)
			if e != nil {
				return e
			}
			if v.Version != in.Expected || v.Parent != in.Parent {
				return identity.ErrConflict
			}
			if _, e = tx.ExecContext(ctx, `UPDATE classroom_course_nodes SET name=?,version=version+1 WHERE id=?`, in.Name, id); e != nil {
				return e
			}
		}
		var e error
		out, e = courseNode(ctx, tx, p.ClassID, id)
		return e
	})
	return
}
func (s *Store) DeleteCourseNode(ctx context.Context, p identity.Principal, id string, version int) error {
	if p.Role != "teacher" {
		return identity.ErrForbidden
	}
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v, e := courseNode(ctx, tx, p.ClassID, id)
		if e != nil {
			return e
		}
		if v.Version != version {
			return identity.ErrConflict
		}
		// Preserve node IDs as tombstones so old presets become invalid, not wider.
		if _, e = tx.ExecContext(ctx, `UPDATE classroom_course_links l JOIN classroom_course_nodes n ON n.id=l.node_id AND n.class_id=l.class_id SET l.node_id=NULL,l.version=l.version+1 WHERE l.class_id=? AND (n.id=? OR n.parent_id=?)`, p.ClassID, id, id); e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, `UPDATE classroom_course_nodes SET active=FALSE,version=version+1 WHERE class_id=? AND (id=? OR parent_id=?)`, p.ClassID, id, id)
		return e
	})
}
func courseContent(ctx context.Context, tx *sql.Tx, p identity.Principal, kind, id string) (title string, e error) {
	if !materials.ValidID(id) {
		return "", identity.ErrInvalid
	}
	switch kind {
	case "material":
		var v materials.Document
		v, e = visibleMaterial(ctx, tx, p, id, false)
		title = v.Material.Title
	case "document":
		v, err := visibleDocument(ctx, tx, p, id, false)
		e = err
		title = v.Document.Title
	case "assignment":
		v, err := visibleAssignment(ctx, tx, p, id, false)
		e = err
		title = v.Title
	default:
		return "", identity.ErrInvalid
	}
	return
}
func (s *Store) CourseLink(ctx context.Context, p identity.Principal, kind, id string, in *CourseLinkEdit) (out CourseLink, e error) {
	if in != nil && p.Role != "teacher" {
		return out, identity.ErrForbidden
	}
	e = s.assignmentTx(ctx, p, in != nil, func(ctx context.Context, tx *sql.Tx) error {
		title, e := courseContent(ctx, tx, p, kind, id)
		if e != nil {
			return e
		}
		out = CourseLink{Kind: kind, ID: id, Title: title}
		e = tx.QueryRowContext(ctx, `SELECT COALESCE(node_id,''),version FROM classroom_course_links WHERE class_id=? AND kind=? AND content_id=? FOR UPDATE`, p.ClassID, kind, id).Scan(&out.Node, &out.Version)
		if e != nil && !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		if in == nil {
			return nil
		}
		if in.Expected != out.Version {
			return identity.ErrConflict
		}
		if in.Node != "" {
			if !materials.ValidID(in.Node) {
				return identity.ErrInvalid
			}
			if _, e = courseNode(ctx, tx, p.ClassID, in.Node); e != nil {
				return e
			}
		}
		if out.Version == 0 {
			_, e = tx.ExecContext(ctx, `INSERT INTO classroom_course_links(class_id,kind,content_id,node_id) VALUES(?,?,?,NULLIF(?,''))`, p.ClassID, kind, id, in.Node)
		} else {
			_, e = tx.ExecContext(ctx, `UPDATE classroom_course_links SET node_id=NULLIF(?,''),version=version+1 WHERE class_id=? AND kind=? AND content_id=?`, in.Node, p.ClassID, kind, id)
		}
		out.Node = in.Node
		out.Version++
		return e
	})
	return
}

// Conditions are applied inside the candidate SELECT before its ORDER/LIMIT.
// Empty explicit references mean no candidates, never the whole classroom.
func courseScopeSQL(alias, kind, node string, refs []classscope.Reference) (string, []any) {
	if node != "" {
		return `EXISTS(SELECT 1 FROM classroom_course_links sl JOIN classroom_course_nodes sn ON sn.id=sl.node_id AND sn.class_id=sl.class_id WHERE sl.class_id=` + alias + `.class_id AND sl.kind=? AND sl.content_id=` + alias + `.id AND sn.active AND (sn.id=? OR sn.parent_id=?))`, []any{kind, node, node}
	}
	ids := []any{}
	marks := []string{}
	for _, r := range refs {
		if r.Kind == kind {
			ids = append(ids, r.ID)
			marks = append(marks, "?")
		}
	}
	if len(ids) == 0 {
		return "FALSE", nil
	}
	return alias + ".id IN (" + strings.Join(marks, ",") + ")", ids
}
func (s *Store) CourseContents(ctx context.Context, p identity.Principal, kind, node, before string) (out []CourseLink, e error) {
	out = []CourseLink{}
	if kind != "material" && kind != "document" && kind != "assignment" {
		return out, identity.ErrInvalid
	}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		if node != "all" && node != "unclassified" {
			if !materials.ValidID(node) {
				return identity.ErrInvalid
			}
			if _, e := courseNode(ctx, tx, p.ClassID, node); e != nil {
				return e
			}
		}
		table := map[string]string{"material": "materials", "document": "documents", "assignment": "assignments"}[kind]
		filter, args := "TRUE", []any{}
		if node == "unclassified" {
			filter = "l.node_id IS NULL"
		} else if node != "all" {
			filter, args = courseScopeSQL("c", kind, node, nil)
		}
		var values []any
		if kind == "assignment" {
			visible, scopeArgs := assignmentaccess.Scope(p)
			table = "(SELECT a.id,a.title,a.class_id FROM assignments a WHERE " + visible + ")"
			values = scopeArgs
		}
		values = append(values, kind, p.ClassID, before, before)
		values = append(values, args...)
		rows, e := tx.QueryContext(ctx, `SELECT c.id,c.title,COALESCE(l.node_id,''),COALESCE(l.version,0) FROM `+table+` c LEFT JOIN classroom_course_links l ON l.class_id=c.class_id AND l.kind=? AND l.content_id=c.id WHERE c.class_id=? AND (?='0' OR c.id<?) AND `+filter+` ORDER BY c.id DESC LIMIT 20`, values...)
		if e != nil {
			return e
		}
		for rows.Next() {
			v := CourseLink{Kind: kind}
			if e = rows.Scan(&v.ID, &v.Title, &v.Node, &v.Version); e != nil {
				rows.Close()
				return e
			}
			out = append(out, v)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		authorized := []CourseLink{}
		for _, v := range out {
			if _, e = courseContent(ctx, tx, p, kind, v.ID); errors.Is(e, identity.ErrNotFound) {
				continue
			} else if e != nil {
				return e
			}
			authorized = append(authorized, v)
		}
		out = authorized
		return nil
	})
	return
}
func readContextPreset(ctx context.Context, tx *sql.Tx, p identity.Principal, id string) (v ContextPreset, e error) {
	var refs, skills []byte
	e = tx.QueryRowContext(ctx, `SELECT id,name,COALESCE(node_id,''),sources,skill_ids,version FROM assistant_context_presets WHERE id=? AND user_id=? AND class_id=? AND active FOR SHARE`, id, p.UserID, p.ClassID).Scan(&v.ID, &v.Name, &v.Node, &refs, &skills, &v.Version)
	if e != nil {
		return v, materialError(ctx, e)
	}
	if e = json.Unmarshal(refs, &v.Sources); e == nil {
		e = json.Unmarshal(skills, &v.Skills)
	}
	return
}
func validateContextPreset(ctx context.Context, tx *sql.Tx, p identity.Principal, v ContextPreset) error {
	if v.Node != "" {
		if _, e := courseNode(ctx, tx, p.ClassID, v.Node); e != nil {
			return identity.ErrConflict
		}
	}
	for _, r := range v.Sources {
		if _, e := teachingSource(ctx, tx, p.ClassID, r.Kind, r.ID); e != nil {
			return e
		}
	}
	for _, id := range v.Skills {
		var n int
		if e := tx.QueryRowContext(ctx, `SELECT 1 FROM assistant_skill_versions WHERE user_id=? AND class_id=? AND skill_id=? LIMIT 1`, p.UserID, p.ClassID, id).Scan(&n); e != nil {
			return materialError(ctx, e)
		}
	}
	return nil
}
func (s *Store) ContextPresets(ctx context.Context, p identity.Principal, before string) (out []ContextPreset, e error) {
	out = []ContextPreset{}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		rows, e := tx.QueryContext(ctx, `SELECT id FROM assistant_context_presets WHERE user_id=? AND class_id=? AND active AND (?='0' OR id<?) ORDER BY id DESC LIMIT 20`, p.UserID, p.ClassID, before, before)
		if e != nil {
			return e
		}
		ids := []string{}
		for rows.Next() {
			var id string
			if e = rows.Scan(&id); e != nil {
				rows.Close()
				return e
			}
			ids = append(ids, id)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, id := range ids {
			v, e := readContextPreset(ctx, tx, p, id)
			if e != nil {
				return e
			}
			out = append(out, v)
		}
		return nil
	})
	return
}
func (s *Store) SaveContextPreset(ctx context.Context, p identity.Principal, id string, in ContextPresetEdit) (out ContextPreset, e error) {
	if !materials.Text(in.Name, 1, 120) || strings.TrimSpace(in.Name) == "" || in.Expected < 0 || in.Sources == nil || in.Skills == nil || len(in.Sources) > 32 || len(in.Skills) > 3 || (in.Node == "" && len(in.Sources) == 0) || (in.Node != "" && (!materials.ValidID(in.Node) || len(in.Sources) != 0)) {
		return out, identity.ErrInvalid
	}
	seen := map[string]bool{}
	for _, r := range in.Sources {
		key := r.Kind + ":" + r.ID
		if !materials.ValidID(r.ID) || (r.Kind != "material" && r.Kind != "document") || seen[key] {
			return out, identity.ErrInvalid
		}
		seen[key] = true
	}
	for _, id := range in.Skills {
		if !teachingKey(id) || seen[id] {
			return out, identity.ErrInvalid
		}
		seen[id] = true
	}
	e = s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v := ContextPreset{Name: in.Name, Node: in.Node, Sources: in.Sources, Skills: in.Skills}
		if e := validateContextPreset(ctx, tx, p, v); e != nil {
			return e
		}
		refs, _ := json.Marshal(in.Sources)
		skills, _ := json.Marshal(in.Skills)
		if id == "" {
			if in.Expected != 0 {
				return identity.ErrConflict
			}
			r, e := tx.ExecContext(ctx, `INSERT INTO assistant_context_presets(user_id,class_id,name,node_id,sources,skill_ids) VALUES(?,?,?,NULLIF(?,''),?,?)`, p.UserID, p.ClassID, in.Name, in.Node, refs, skills)
			if e != nil {
				return e
			}
			n, e := r.LastInsertId()
			if e != nil {
				return e
			}
			id = strconv.FormatInt(n, 10)
		} else {
			v, e := readContextPreset(ctx, tx, p, id)
			if e != nil {
				return e
			}
			if v.Version != in.Expected {
				return identity.ErrConflict
			}
			if _, e = tx.ExecContext(ctx, `UPDATE assistant_context_presets SET name=?,node_id=NULLIF(?,''),sources=?,skill_ids=?,version=version+1 WHERE id=?`, in.Name, in.Node, refs, skills, id); e != nil {
				return e
			}
		}
		var e error
		out, e = readContextPreset(ctx, tx, p, id)
		return e
	})
	return
}
func (s *Store) DeleteContextPreset(ctx context.Context, p identity.Principal, id string, version int) error {
	return s.assignmentTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readContextPreset(ctx, tx, p, id)
		if e != nil {
			return e
		}
		if v.Version != version {
			return identity.ErrConflict
		}
		_, e = tx.ExecContext(ctx, `UPDATE assistant_context_presets SET active=FALSE,version=version+1 WHERE id=?`, id)
		return e
	})
}
func (s *Store) ResolveContext(ctx context.Context, p identity.Principal, selection classscope.Selection) (out *classscope.Scope, e error) {
	if !materials.ValidID(selection.ID) || selection.Version < 1 {
		return nil, identity.ErrInvalid
	}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readContextPreset(ctx, tx, p, selection.ID)
		if e != nil {
			return e
		}
		if v.Version != selection.Version {
			return identity.ErrConflict
		}
		if e = validateContextPreset(ctx, tx, p, v); e != nil {
			return e
		}
		out = &classscope.Scope{Selection: selection, Name: v.Name, Node: v.Node, References: v.Sources, Skills: v.Skills}
		return nil
	})
	return
}
func (s *Store) ScopedDocuments(ctx context.Context, p identity.Principal, question string) (out []classscope.DocumentSource, e error) {
	scope := classscope.From(ctx)
	if scope == nil {
		return nil, identity.ErrInvalid
	}
	out = []classscope.DocumentSource{}
	e = s.assignmentTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readContextPreset(ctx, tx, p, scope.Selection.ID)
		if e != nil {
			return e
		}
		if v.Version != scope.Selection.Version {
			return identity.ErrConflict
		}
		if e = validateContextPreset(ctx, tx, p, v); e != nil {
			return e
		}
		filter, args := courseScopeSQL("d", "document", scope.Node, scope.References)
		values := []any{p.ClassID, question}
		values = append(values, args...)
		rows, e := tx.QueryContext(ctx, `SELECT d.id FROM documents d LEFT JOIN document_ocr_heads h ON h.document_id=d.id AND h.class_id=d.class_id LEFT JOIN document_ocr_revisions r ON r.document_id=h.document_id AND r.class_id=h.class_id AND r.revision=h.published_revision WHERE d.class_id=? AND ((d.status='ready' AND d.body IS NOT NULL) OR (d.status='needs_ocr' AND r.kind='review' AND r.revision>=2 AND r.original_version=1 AND h.published_revision<=h.latest_revision)) AND INSTR(CAST(CASE WHEN d.status='ready' THEN d.body ELSE r.body END AS BINARY),CAST(? AS BINARY))>0 AND `+filter+` ORDER BY d.id DESC LIMIT 5`, values...)
		if e != nil {
			return e
		}
		ids := []string{}
		for rows.Next() {
			var id string
			if e = rows.Scan(&id); e != nil {
				rows.Close()
				return e
			}
			ids = append(ids, id)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, id := range ids {
			name, body, version, e := classscope.DocumentBody(ctx, tx, p.ClassID, id)
			if e != nil {
				return e
			}
			out = append(out, classscope.DocumentExcerpt(id, name, body, version, question))
		}
		return nil
	})
	return
}
