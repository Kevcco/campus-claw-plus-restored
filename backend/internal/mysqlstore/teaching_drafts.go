package mysqlstore

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

type TeachingSource struct {
	Kind        string `json:"kind"`
	ID          string `json:"id"`
	Version     string `json:"version"`
	Title       string `json:"title"`
	Excerpt     string `json:"excerpt"`
	Truncated   bool   `json:"truncated"`
	Unavailable bool   `json:"unavailable"`
	Cursor      string `json:"cursor"`
}
type TeachingContent struct {
	Title    string                     `json:"title"`
	Body     string                     `json:"body"`
	Exercise string                     `json:"exercise"`
	Criteria []teachingskills.Criterion `json:"criteria"`
}
type TeachingDraft struct {
	TeachingContent
	ID             string           `json:"id"`
	Kind           string           `json:"kind"`
	Goal           string           `json:"goal"`
	Sources        []TeachingSource `json:"sources"`
	Deadline       string           `json:"deadline"`
	Version        int              `json:"version"`
	State          string           `json:"state"`
	Converted      bool             `json:"converted"`
	AssignmentID   string           `json:"assignment_id"`
	Attempt        string           `json:"-"`
	PublishRequest string           `json:"-"`
	PublishVersion int              `json:"-"`
}
type TeachingCreate struct {
	Request string `json:"request_id"`
	Kind    string `json:"kind"`
	Goal    string `json:"goal"`
	Sources []struct {
		Kind    string `json:"kind"`
		ID      string `json:"id"`
		Version string `json:"version"`
	} `json:"sources"`
}
type TeachingEdit struct {
	TeachingContent
	Expected int    `json:"expected_version"`
	Deadline string `json:"deadline"`
}
type TeachingAction struct {
	Expected int    `json:"expected_version"`
	Request  string `json:"request_id"`
}

func teachingKey(v string) bool {
	b, e := hex.DecodeString(v)
	return e == nil && len(b) == 16 && hex.EncodeToString(b) == v
}
func (v TeachingContent) Valid() bool {
	return materials.Text(v.Title, 1, 200) && materials.Text(v.Body, 1, 16000) && materials.Text(v.Exercise, 1, 20000) && (assignmentgrading.RubricInput{AssignmentVersion: 1, Criteria: v.Criteria}).Valid()
}
func (s *Store) teachingTx(ctx context.Context, p identity.Principal, write bool, fn func(context.Context, *sql.Tx) error) error {
	if p.Role != "teacher" {
		return identity.ErrForbidden
	}
	return s.assignmentTx(ctx, p, write, fn)
}

// Sources are read under the same locks as the final draft write. Neither an
// unreviewed OCR attempt nor a version supplied by the browser becomes evidence.
func teachingSource(ctx context.Context, tx *sql.Tx, class, kind, id string) (out TeachingSource, err error) {
	out = TeachingSource{Kind: kind, ID: id}
	if !materials.ValidID(id) || (kind != "material" && kind != "document") {
		return out, identity.ErrInvalid
	}
	var body, revision string
	if kind == "material" {
		err = tx.QueryRowContext(ctx, "SELECT title,body,CAST(version AS CHAR) FROM materials WHERE id=? AND class_id=? AND index_status='ready' FOR SHARE", id, class).Scan(&out.Title, &body, &revision)
	} else {
		var status string
		var content sql.NullString
		err = tx.QueryRowContext(ctx, "SELECT title,status,body,CAST(version AS CHAR) FROM documents WHERE id=? AND class_id=? FOR SHARE", id, class).Scan(&out.Title, &status, &content, &revision)
		if err == nil {
			if status == "ready" && content.Valid {
				body = content.String
			} else if status == "needs_ocr" {
				var rev int
				var pages []byte
				err = tx.QueryRowContext(ctx, `SELECT r.revision,r.body,r.pages FROM document_ocr_heads h JOIN document_ocr_revisions r ON r.document_id=h.document_id AND r.class_id=h.class_id AND r.revision=h.published_revision WHERE h.document_id=? AND h.class_id=? AND r.original_version=1 AND r.kind='review' AND r.revision>=2 AND h.published_revision<=h.latest_revision FOR SHARE`, id, class).Scan(&rev, &body, &pages)
				if err == nil && !ocrreview.ValidPublishedContent(rev, body, pages) {
					err = identity.ErrNotFound
				}
				revision += "/ocr/" + strconv.Itoa(rev)
			} else {
				err = identity.ErrNotFound
			}
		}
	}
	if errors.Is(err, identity.ErrNotFound) {
		return out, err
	}
	if err != nil {
		return out, materialError(ctx, err)
	}
	if strings.TrimSpace(body) == "" {
		return out, identity.ErrNotFound
	}
	digest := sha256.Sum256([]byte(out.Title + "\x00" + revision + "\x00" + body))
	out.Version = hex.EncodeToString(digest[:])
	runes := []rune(body)
	out.Truncated = len(runes) > 2000
	if out.Truncated {
		runes = runes[:2000]
	}
	out.Excerpt = string(runes)
	return out, nil
}

func (s *Store) TeachingSources(ctx context.Context, p identity.Principal, before string) (out []TeachingSource, err error) {
	out = []TeachingSource{}
	err = s.teachingTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		rows, e := tx.QueryContext(ctx, `SELECT kind,id,page_key FROM (SELECT 'material' kind,id,id*2 page_key FROM materials WHERE class_id=? AND index_status='ready' UNION ALL SELECT 'document',id,id*2+1 FROM documents d WHERE class_id=? AND (status='ready' OR (status='needs_ocr' AND EXISTS(SELECT 1 FROM document_ocr_heads h WHERE h.document_id=d.id AND h.class_id=d.class_id AND h.published_revision>=2)))) c WHERE (?='0' OR page_key<?) ORDER BY page_key DESC LIMIT 20`, p.ClassID, p.ClassID, before, before)
		if e != nil {
			return e
		}
		type key struct{ kind, id, cursor string }
		keys := []key{}
		for rows.Next() {
			var k key
			if e = rows.Scan(&k.kind, &k.id, &k.cursor); e != nil {
				rows.Close()
				return e
			}
			keys = append(keys, k)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, k := range keys {
			v, e := teachingSource(ctx, tx, p.ClassID, k.kind, k.id)
			if e != nil {
				if errors.Is(e, identity.ErrNotFound) {
					v = TeachingSource{Kind: k.kind, ID: k.id, Title: "资料当前不可用", Unavailable: true}
				} else {
					return e
				}
			}
			v.Cursor = k.cursor
			out = append(out, v)
		}
		return nil
	})
	return
}

const teachingColumns = `id,kind,goal,sources,title,body,exercise,criteria,deadline,version,state,converted,COALESCE(CAST(assignment_id AS CHAR),''),COALESCE(attempt_id,''),COALESCE(publish_request,''),COALESCE(publish_version,0)`

func readTeaching(ctx context.Context, tx *sql.Tx, p identity.Principal, id string) (v TeachingDraft, err error) {
	var sources, criteria []byte
	err = tx.QueryRowContext(ctx, "SELECT "+teachingColumns+" FROM teacher_instruction_drafts WHERE id=? AND user_id=? AND class_id=? FOR UPDATE", id, p.UserID, p.ClassID).Scan(&v.ID, &v.Kind, &v.Goal, &sources, &v.Title, &v.Body, &v.Exercise, &criteria, &v.Deadline, &v.Version, &v.State, &v.Converted, &v.AssignmentID, &v.Attempt, &v.PublishRequest, &v.PublishVersion)
	if err != nil {
		return v, materialError(ctx, err)
	}
	if strictjson.Decode(sources, &v.Sources) != nil || strictjson.Decode(criteria, &v.Criteria) != nil {
		return v, identity.ErrUnavailable
	}
	if v.State == "generating" {
		var expired bool
		if err = tx.QueryRowContext(ctx, "SELECT deadline_at<=UTC_TIMESTAMP(3) FROM teacher_instruction_attempts WHERE id=? AND draft_id=?", v.Attempt, v.ID).Scan(&expired); err != nil {
			return v, err
		}
		// A durable sent attempt remains non-replayable after a process interruption.
		if expired {
			v.State = "unknown"
		}
	}
	return
}
func checkTeachingSources(ctx context.Context, tx *sql.Tx, p identity.Principal, v *TeachingDraft, required bool) error {
	for i, old := range v.Sources {
		current, e := teachingSource(ctx, tx, p.ClassID, old.Kind, old.ID)
		if e != nil && !errors.Is(e, identity.ErrNotFound) {
			return e
		}
		if e != nil || current.Version != old.Version {
			if required {
				return identity.ErrConflict
			}
			old.Excerpt = ""
			old.Unavailable = true
			v.Sources[i] = old
		} else {
			v.Sources[i] = current
		}
	}
	return nil
}
func (s *Store) TeachingDraft(ctx context.Context, p identity.Principal, id string) (v TeachingDraft, err error) {
	if !materials.ValidID(id) {
		return v, identity.ErrInvalid
	}
	err = s.teachingTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		var e error
		v, e = readTeaching(ctx, tx, p, id)
		if e == nil {
			e = checkTeachingSources(ctx, tx, p, &v, false)
		}
		return e
	})
	return
}
func (s *Store) TeachingDrafts(ctx context.Context, p identity.Principal, before string) (out []TeachingDraft, err error) {
	out = []TeachingDraft{}
	err = s.teachingTx(ctx, p, false, func(ctx context.Context, tx *sql.Tx) error {
		rows, e := tx.QueryContext(ctx, "SELECT id,title,kind,version,state,converted,COALESCE(CAST(assignment_id AS CHAR),'') FROM teacher_instruction_drafts WHERE user_id=? AND class_id=? AND (?='0' OR id<?) ORDER BY id DESC LIMIT 20", p.UserID, p.ClassID, before, before)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			v := TeachingDraft{Sources: []TeachingSource{}, TeachingContent: TeachingContent{Criteria: []teachingskills.Criterion{}}}
			if e = rows.Scan(&v.ID, &v.Title, &v.Kind, &v.Version, &v.State, &v.Converted, &v.AssignmentID); e != nil {
				return e
			}
			out = append(out, v)
		}
		return rows.Err()
	})
	return
}
func (s *Store) CreateTeachingDraft(ctx context.Context, p identity.Principal, in TeachingCreate) (out TeachingDraft, err error) {
	if !teachingKey(in.Request) || (in.Kind != "lesson" && in.Kind != "exercises") || !materials.Text(in.Goal, 1, 1600) || len(in.Sources) < 1 || len(in.Sources) > 4 {
		return out, identity.ErrInvalid
	}
	raw, _ := json.Marshal(in)
	digest := sha256.Sum256(raw)
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var id string
		var previous []byte
		e := tx.QueryRowContext(ctx, "SELECT id,request_digest FROM teacher_instruction_drafts WHERE user_id=? AND class_id=? AND request_id=? FOR UPDATE", p.UserID, p.ClassID, in.Request).Scan(&id, &previous)
		if e == nil {
			if hex.EncodeToString(previous) != hex.EncodeToString(digest[:]) {
				return identity.ErrConflict
			}
			out, e = readTeaching(ctx, tx, p, id)
			if e == nil {
				e = checkTeachingSources(ctx, tx, p, &out, false)
			}
			return e
		}
		if !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		sources := []TeachingSource{}
		seen := map[string]bool{}
		for _, ref := range in.Sources {
			key := ref.Kind + "/" + ref.ID
			if seen[key] {
				return identity.ErrInvalid
			}
			seen[key] = true
			v, e := teachingSource(ctx, tx, p.ClassID, ref.Kind, ref.ID)
			if e != nil {
				return e
			}
			if v.Version != ref.Version {
				return identity.ErrConflict
			}
			v.Excerpt = ""
			sources = append(sources, v)
		}
		data, _ := json.Marshal(sources)
		r, e := tx.ExecContext(ctx, `INSERT INTO teacher_instruction_drafts(user_id,class_id,request_id,request_digest,kind,goal,sources,title,body,exercise,criteria) VALUES(?,?,?,?,?,?,?,'未命名教学草稿','','',JSON_ARRAY())`, p.UserID, p.ClassID, in.Request, digest[:], in.Kind, in.Goal, data)
		if e != nil {
			return e
		}
		n, e := r.LastInsertId()
		if e != nil {
			return e
		}
		out, e = readTeaching(ctx, tx, p, strconv.FormatInt(n, 10))
		if e == nil {
			e = checkTeachingSources(ctx, tx, p, &out, false)
		}
		return e
	})
	return
}
func teachingWritable(v TeachingDraft, expected int) error {
	if expected < 1 || v.Version != expected || v.State == "generating" || v.State == "published" {
		return identity.ErrConflict
	}
	return nil
}
func (s *Store) EditTeachingDraft(ctx context.Context, p identity.Principal, id string, in TeachingEdit) (out TeachingDraft, err error) {
	if !in.TeachingContent.Valid() || !materials.ValidID(id) || len(in.Deadline) > 32 {
		return out, identity.ErrInvalid
	}
	if in.Deadline != "" {
		if _, e := time.Parse(assignments.Timestamp, in.Deadline); e != nil {
			return out, identity.ErrInvalid
		}
	}
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readTeaching(ctx, tx, p, id)
		if e != nil {
			return e
		}
		if e = teachingWritable(v, in.Expected); e != nil {
			return e
		}
		if e = checkTeachingSources(ctx, tx, p, &v, true); e != nil {
			return e
		}
		raw, _ := json.Marshal(in.Criteria)
		_, e = tx.ExecContext(ctx, `UPDATE teacher_instruction_drafts SET title=?,body=?,exercise=?,criteria=?,deadline=?,state='saved',version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?`, in.Title, in.Body, in.Exercise, raw, in.Deadline, id)
		if e != nil {
			return e
		}
		out, e = readTeaching(ctx, tx, p, id)
		if e == nil {
			e = checkTeachingSources(ctx, tx, p, &out, false)
		}
		return e
	})
	return
}

func (s *Store) BeginTeachingGeneration(ctx context.Context, p identity.Principal, id string, in TeachingAction) (v TeachingDraft, started bool, err error) {
	if !materials.ValidID(id) || !teachingKey(in.Request) || in.Expected < 1 {
		return v, false, identity.ErrInvalid
	}
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		var e error
		v, e = readTeaching(ctx, tx, p, id)
		if e != nil {
			return e
		}
		var expected int
		e = tx.QueryRowContext(ctx, "SELECT expected_version FROM teacher_instruction_attempts WHERE draft_id=? AND request_id=?", id, in.Request).Scan(&expected)
		if e == nil {
			if expected != in.Expected {
				return identity.ErrConflict
			}
			return checkTeachingSources(ctx, tx, p, &v, false)
		}
		if !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		if e = teachingWritable(v, in.Expected); e != nil {
			return e
		}
		if e = checkTeachingSources(ctx, tx, p, &v, true); e != nil {
			return e
		}
		var random [16]byte
		if _, e = rand.Read(random[:]); e != nil {
			return e
		}
		v.Attempt = hex.EncodeToString(random[:])
		_, e = tx.ExecContext(ctx, `INSERT INTO teacher_instruction_attempts(id,draft_id,request_id,expected_version,state,deadline_at) VALUES(?,?,?,?,'sent',UTC_TIMESTAMP(3)+INTERVAL 45 SECOND)`, v.Attempt, id, in.Request, in.Expected)
		if e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_drafts SET state='generating',attempt_id=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?", v.Attempt, id)
		if e == nil {
			v.Version++
			v.State = "generating"
			started = true
		}
		return e
	})
	return
}

// Failure recording needs no active browser session and never changes draft
// contents. It may only settle the exact still-current, previously sent attempt.
func (s *Store) FailTeachingGeneration(ctx context.Context, id, attempt, state string) error {
	if state != "failed" && state != "unknown" {
		return identity.ErrInvalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var current string
	if e = tx.QueryRowContext(ctx, "SELECT COALESCE(attempt_id,'') FROM teacher_instruction_drafts WHERE id=? FOR UPDATE", id).Scan(&current); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_attempts SET state=? WHERE id=? AND draft_id=? AND state='sent'", state, attempt, id); e != nil {
		return e
	}
	if current == attempt {
		if _, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_drafts SET state=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND state='generating'", state, id); e != nil {
			return e
		}
	}
	return tx.Commit()
}
func (s *Store) FinishTeachingGeneration(ctx context.Context, p identity.Principal, v TeachingDraft, content TeachingContent) (out TeachingDraft, err error) {
	if !content.Valid() {
		return out, identity.ErrInvalid
	}
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		current, e := readTeaching(ctx, tx, p, v.ID)
		if e != nil {
			return e
		}
		if current.Attempt != v.Attempt || current.State != "generating" || current.Version != v.Version {
			return identity.ErrConflict
		}
		if e = checkTeachingSources(ctx, tx, p, &current, true); e != nil {
			return e
		}
		raw, _ := json.Marshal(content.Criteria)
		_, e = tx.ExecContext(ctx, `UPDATE teacher_instruction_drafts SET title=?,body=?,exercise=?,criteria=?,state='ready',version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?`, content.Title, content.Body, content.Exercise, raw, v.ID)
		if e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_attempts SET state='ready' WHERE id=? AND draft_id=? AND state='sent'", v.Attempt, v.ID)
		if e != nil {
			return e
		}
		out, e = readTeaching(ctx, tx, p, v.ID)
		if e == nil {
			e = checkTeachingSources(ctx, tx, p, &out, false)
		}
		return e
	})
	return
}
func (s *Store) ConvertTeachingDraft(ctx context.Context, p identity.Principal, id string, in TeachingAction) (out TeachingDraft, err error) {
	if !materials.ValidID(id) || in.Expected < 1 || in.Request != "" {
		return out, identity.ErrInvalid
	}
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readTeaching(ctx, tx, p, id)
		if e != nil {
			return e
		}
		if e = checkTeachingSources(ctx, tx, p, &v, true); e != nil {
			return e
		}
		if v.Converted {
			if in.Expected != v.Version && in.Expected != v.Version-1 {
				return identity.ErrConflict
			}
			out = v
			return nil
		}
		if e = teachingWritable(v, in.Expected); e != nil {
			return e
		}
		if !v.TeachingContent.Valid() {
			return identity.ErrInvalid
		}
		_, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_drafts SET converted=TRUE,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?", id)
		if e != nil {
			return e
		}
		v.Converted = true
		v.Version++
		out = v
		return nil
	})
	return
}
func (s *Store) PublishTeachingDraft(ctx context.Context, p identity.Principal, id string, in TeachingAction) (out TeachingDraft, err error) {
	if !materials.ValidID(id) || !teachingKey(in.Request) || in.Expected < 1 {
		return out, identity.ErrInvalid
	}
	err = s.teachingTx(ctx, p, true, func(ctx context.Context, tx *sql.Tx) error {
		v, e := readTeaching(ctx, tx, p, id)
		if e != nil {
			return e
		}
		if v.AssignmentID != "" {
			if v.PublishRequest != in.Request || v.PublishVersion != in.Expected {
				return identity.ErrConflict
			}
			out = v
			return checkTeachingSources(ctx, tx, p, &out, false)
		}
		if e = teachingWritable(v, in.Expected); e != nil {
			return e
		}
		if e = checkTeachingSources(ctx, tx, p, &v, true); e != nil {
			return e
		}
		deadline, e := time.Parse(assignments.Timestamp, v.Deadline)
		if e != nil || !v.Converted || !v.TeachingContent.Valid() {
			return identity.ErrInvalid
		}
		now, e := s.assignmentNow(ctx, tx)
		if e != nil {
			return e
		}
		if !now.Before(deadline) {
			return identity.ErrInvalid
		}
		r, e := tx.ExecContext(ctx, "INSERT INTO assignments(class_id,teacher_id,title,description,deadline,version,created_at) VALUES(?,?,?,?,?,1,?)", p.ClassID, p.UserID, v.Title, v.Exercise, deadline, now)
		if e != nil {
			return e
		}
		n, e := r.LastInsertId()
		if e != nil {
			return e
		}
		raw, _ := json.Marshal(v.Criteria)
		_, e = tx.ExecContext(ctx, "INSERT INTO assignment_rubrics(assignment_id,class_id,assignment_version,rubric_version,criteria) VALUES(?,?,1,1,?)", n, p.ClassID, raw)
		if e != nil {
			return e
		}
		if e = s.assignmentHook(ctx, "teaching-publish", 1); e != nil {
			return e
		}
		_, e = tx.ExecContext(ctx, "UPDATE teacher_instruction_drafts SET assignment_id=?,publish_request=?,publish_version=?,state='published',version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?", n, in.Request, in.Expected, id)
		if e != nil {
			return e
		}
		v.AssignmentID = strconv.FormatInt(n, 10)
		v.State = "published"
		v.Version++
		out = v
		return nil
	})
	return
}

func TeachingModelSources(v TeachingDraft) []string {
	sources := []string{fmt.Sprintf("类型：%s。教学目标：%s", v.Kind, v.Goal)}
	for i, source := range v.Sources {
		sources = append(sources, fmt.Sprintf("[资料%d] %s（仅本轮可用片段，原文版本%s）\n%s", i+1, source.Title, source.Version, source.Excerpt))
	}
	return sources
}
