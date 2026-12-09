package assistant

import (
	"context"
	"database/sql"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentaccess"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type Activity struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Submissions int    `json:"submissions"`
	Deadline    string `json:"deadline"`
}
type Overview struct {
	Materials   int        `json:"materials"`
	Assignments int        `json:"assignments"`
	Submissions int        `json:"submissions"`
	Outstanding int        `json:"outstanding"`
	Students    int        `json:"students"`
	ClassName   string     `json:"class_name"`
	Activities  []Activity `json:"activities"`
}

func (s Store) Overview(ctx context.Context, p identity.Principal) (Overview, error) {
	out := Overview{Activities: []Activity{}}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	var role string
	err = tx.QueryRowContext(ctx, "SELECT u.role,c.name FROM users u JOIN classes c ON c.id=? WHERE u.id=? AND "+active, append([]any{p.ClassID, p.UserID}, scope(p)[2:]...)...).Scan(&role, &out.ClassName)
	if err != nil {
		return out, readError(err)
	}
	if role != p.Role {
		return out, identity.ErrForbidden
	}
	teacher := role == "teacher"
	visible, scopeArgs := assignmentaccess.Scope(p)
	args := append(append([]any{}, scopeArgs...), p.ClassID, p.ClassID, p.ClassID, teacher, p.UserID, teacher, p.UserID, teacher, p.ClassID)
	err = tx.QueryRowContext(ctx, `WITH visible_assignments AS (SELECT a.id,a.deadline FROM assignments a WHERE `+visible+`) SELECT
 (SELECT COUNT(*) FROM materials WHERE class_id=?)+(SELECT COUNT(*) FROM documents WHERE class_id=?),
 (SELECT COUNT(*) FROM visible_assignments),
 (SELECT COUNT(*) FROM submissions WHERE class_id=? AND (? OR student_id=?)),
 (SELECT COUNT(*) FROM visible_assignments a WHERE a.deadline>UTC_TIMESTAMP() AND (? OR NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id=a.id AND s.student_id=?))),
 (SELECT COUNT(*) FROM class_memberships m JOIN users u ON u.id=m.user_id WHERE ? AND m.class_id=? AND m.active AND u.enabled AND u.role='student')`, args...).Scan(&out.Materials, &out.Assignments, &out.Submissions, &out.Outstanding, &out.Students)
	if err != nil {
		return out, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT a.id,a.title,DATE_FORMAT(a.deadline,'%Y-%m-%dT%H:%i:%sZ'),
 (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id=a.id AND (? OR s.student_id=?))
 FROM assignments a WHERE `+visible+` ORDER BY a.created_at DESC,a.id DESC LIMIT 6`, append([]any{teacher, p.UserID}, scopeArgs...)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var row Activity
		if err = rows.Scan(&row.ID, &row.Title, &row.Deadline, &row.Submissions); err != nil {
			return out, err
		}
		out.Activities = append(out.Activities, row)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	return out, tx.Commit()
}

type LearningNote struct {
	OriginalTopic      string `json:"original_topic,omitempty"`
	CorrectionVersion  int    `json:"correction_version,omitempty"`
	Confirmed          bool   `json:"confirmed"`
	Topic              string `json:"topic"`
	Source             string `json:"source"`
	Evidence           string `json:"evidence"`
	SubmissionID       string `json:"submission_id,omitempty"`
	PublicationVersion uint64 `json:"publication_version,omitempty"`
}

func (s Store) Remember(ctx context.Context, p identity.Principal, topic, source, evidence string) error {
	topic = strings.TrimSpace(topic)
	if topic == "" || len([]rune(topic)) > 120 || len([]rune(evidence)) > 320 {
		return identity.ErrInvalid
	}
	_, err := s.DB.ExecContext(ctx, `INSERT INTO assistant_learning_notes(user_id,class_id,topic,source,evidence,hidden)
 SELECT ?,?,?,?,?,FALSE WHERE `+active+` ON DUPLICATE KEY UPDATE evidence=IF(hidden,evidence,?),source=IF(hidden,source,?)`, append(append([]any{p.UserID, p.ClassID, topic, source, evidence}, scope(p)[2:]...), evidence, source)...)
	return err
}
func (s Store) Forget(ctx context.Context, p identity.Principal, topic string) error {
	if topic == "" || len([]rune(topic)) > 120 {
		return identity.ErrInvalid
	}
	_, err := s.DB.ExecContext(ctx, `INSERT INTO assistant_learning_notes(user_id,class_id,topic,source,evidence,hidden) SELECT ?,?,?,'','','1' WHERE `+active+` ON DUPLICATE KEY UPDATE hidden=TRUE,source='',evidence=''`, append([]any{p.UserID, p.ClassID, topic}, scope(p)[2:]...)...)
	return err
}
func (s Store) Notes(ctx context.Context, p identity.Principal, reviews bool) ([]LearningNote, error) {
	// Current publications are durable evidence. A later publication supersedes the previous one.
	query := `SELECT topic,source,evidence,'' AS submission_id,0 AS publication_version FROM assistant_learning_notes WHERE user_id=? AND class_id=? AND NOT hidden AND ` + active
	args := scope(p)
	if reviews && p.Role == "student" {
		query += ` UNION ALL SELECT LEFT(item.topic,120),CONCAT('作业反馈 · ',a.title),CONCAT('评分项 ',CAST(item.score/100 AS DECIMAL(10,2)),' / ',CAST(item.maximum/100 AS DECIMAL(10,2)),' 分；教师反馈：',LEFT(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pub.publication,'$.review.reason')),''),320)),CAST(s.id AS CHAR),pub.version
 FROM submissions s JOIN assignments a ON a.id=s.assignment_id AND a.class_id=s.class_id
 JOIN submission_publications pub ON pub.submission_id=s.id
 JOIN JSON_TABLE(pub.publication,'$.review.items[*]' COLUMNS(topic VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci PATH '$.description',score INT PATH '$.score',maximum INT PATH '$.max_score')) item ON TRUE
 WHERE s.student_id=? AND s.class_id=? AND ` + active + ` AND item.score<item.maximum AND item.topic<>'' AND EXISTS (SELECT 1 FROM classroom_publication_heads head WHERE head.submission_id=s.id AND head.version=pub.version)
 AND NOT EXISTS (SELECT 1 FROM assistant_learning_notes n WHERE n.user_id=s.student_id AND n.class_id=s.class_id AND n.topic=LEFT(item.topic,120) AND n.hidden)`
		args = append(args, scope(p)...)
	}
	rows, err := s.DB.QueryContext(ctx, "SELECT topic,source,evidence,submission_id,publication_version FROM ("+query+") notes ORDER BY topic,source,evidence,submission_id,publication_version LIMIT 100", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	notes := []LearningNote{}
	for rows.Next() {
		var n LearningNote
		if err = rows.Scan(&n.Topic, &n.Source, &n.Evidence, &n.SubmissionID, &n.PublicationVersion); err != nil {
			return nil, err
		}
		if len(notes) > 0 && notes[len(notes)-1] == n {
			continue
		}
		notes = append(notes, n)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = rows.Close(); err != nil {
		return nil, err
	}
	corrections, err := s.DB.QueryContext(ctx, `SELECT original_topic,topic,evidence,version FROM assistant_memory_corrections WHERE user_id=? AND class_id=? AND `+active, scope(p)...)
	if err != nil {
		return nil, err
	}
	defer corrections.Close()
	for corrections.Next() {
		var original, topic, evidence string
		var version int
		if err = corrections.Scan(&original, &topic, &evidence, &version); err != nil {
			return nil, err
		}
		for i := range notes {
			if notes[i].Topic == original {
				notes[i].OriginalTopic = original
				notes[i].Topic = topic
				notes[i].Evidence = evidence
				notes[i].CorrectionVersion = version
				notes[i].Confirmed = true
			}
		}
	}
	return notes, corrections.Err()
}

// Corrections only apply while their original source remains visible. Deleted or
// superseded publications cannot be resurrected by a detached personal copy.
func (s Store) CorrectNote(ctx context.Context, p identity.Principal, original, topic, evidence string, version int, reviews bool) error {
	if strings.TrimSpace(topic) == "" || len([]rune(topic)) > 120 || strings.TrimSpace(evidence) == "" || len([]rune(evidence)) > 320 || version < 0 {
		return identity.ErrInvalid
	}
	notes, e := s.Notes(ctx, p, reviews)
	if e != nil {
		return e
	}
	found := false
	for _, n := range notes {
		key := n.OriginalTopic
		if key == "" {
			key = n.Topic
		}
		if key == original && n.CorrectionVersion == version {
			found = true
		}
	}
	if !found {
		return identity.ErrConflict
	}
	var result sql.Result
	if version == 0 {
		result, e = s.DB.ExecContext(ctx, `INSERT INTO assistant_memory_corrections(user_id,class_id,original_topic,topic,evidence) SELECT ?,?,?,?,? WHERE `+active, append([]any{p.UserID, p.ClassID, original, topic, evidence}, scope(p)[2:]...)...)
	} else {
		result, e = s.DB.ExecContext(ctx, `UPDATE assistant_memory_corrections SET topic=?,evidence=?,version=version+1 WHERE user_id=? AND class_id=? AND original_topic=? AND version=? AND `+active, append([]any{topic, evidence, p.UserID, p.ClassID, original, version}, scope(p)[2:]...)...)
	}
	if e != nil {
		return e
	}
	n, e := result.RowsAffected()
	if e == nil && n != 1 {
		return identity.ErrConflict
	}
	return e
}
