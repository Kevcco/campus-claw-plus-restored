package assistant

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

//go:embed 001_conversations.sql
var migration string

//go:embed 002_workspace.sql
var workspaceMigration string

//go:embed 003_learning_notes.sql
var notesMigration string

//go:embed 004_conversation_titles.sql
var titlesMigration string

//go:embed 005_capability_workspace.sql
var capabilitiesMigration string

//go:embed 006_agent_connections.sql
var connectionsMigration string

//go:embed 007_answer_evidence.sql
var evidenceMigration string

//go:embed 008_personal_models.sql
var personalModelsMigration string

//go:embed 009_teaching_drafts.sql
var teachingMigration string

//go:embed 010_review_rechecks.sql
var rechecksMigration string

//go:embed 011_course_contexts.sql
var coursesMigration string

//go:embed 012_personal_materials.sql
var personalMaterialsMigration string

//go:embed 013_learning_labels.sql
var learningLabelsMigration string

//go:embed 014_practice.sql
var practiceMigration string

type Store struct{ DB *sql.DB }

// Install runs only from an explicit offline command against a provisioned database.
func (s Store) Install(ctx context.Context) error {
	for _, statement := range strings.Split(migration+";"+workspaceMigration+";"+notesMigration+";"+titlesMigration+";"+capabilitiesMigration+";"+connectionsMigration+";"+evidenceMigration+";"+personalModelsMigration+";"+teachingMigration+";"+rechecksMigration+";"+coursesMigration+";"+personalMaterialsMigration+";"+learningLabelsMigration+";"+practiceMigration+";"+practiceGenerationsMigration+";"+materialSubjectsMigration, ";") {
		if strings.TrimSpace(statement) == "" {
			continue
		}
		if _, err := s.DB.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return s.Check(ctx)
}

func (s Store) Check(ctx context.Context) error {
	materialRows, err := s.DB.QueryContext(ctx, "SELECT class_id, kind, resource_id, subject FROM learning_material_subjects LIMIT 0")
	if err != nil {
		return err
	}
	if err = materialRows.Close(); err != nil {
		return err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT c.user_id,c.class_id,t.client_message_id,t.message_digest,
t.attempt_id,t.status,t.body,t.last_seq,t.version,t.error_code,t.deadline_at,t.updated_at,sv.skill_id,sv.version,sv.body,st.request_id,st.digest,st.state,st.answer,st.created_at,fr.submission_id,fr.publication_version,sk.selection
FROM assistant_conversations c JOIN assistant_turns t ON t.conversation_id=c.id LEFT JOIN assistant_questions q ON q.turn_id=t.id LEFT JOIN assistant_profiles p ON p.user_id=c.user_id AND p.class_id=c.class_id LEFT JOIN assistant_files f ON f.conversation_id=c.id LEFT JOIN assistant_learning_notes n ON n.user_id=c.user_id AND n.class_id=c.class_id LEFT JOIN assistant_skill_versions sv ON sv.user_id=c.user_id AND sv.class_id=c.class_id LEFT JOIN assistant_skill_trials st ON st.user_id=c.user_id AND st.class_id=c.class_id LEFT JOIN assistant_feedback_reads fr ON fr.user_id=c.user_id AND fr.class_id=c.class_id LEFT JOIN assistant_turn_skills sk ON sk.turn_id=t.id LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT ec.credential,ec.catalogue,ec.selected_tools,st.step_number,st.duration_ms,co.arguments,co.approved,mc.original_topic,mc.topic,mc.evidence,mc.version FROM assistant_external_connections ec LEFT JOIN assistant_agent_steps st ON FALSE LEFT JOIN assistant_external_consents co ON FALSE LEFT JOIN assistant_memory_corrections mc ON FALSE LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT e.turn_id,e.sources,e.source_digest,c.teacher_id,c.class_id,c.answer_digest,c.source_digest,c.reason,c.correction,c.version,c.state FROM assistant_answer_evidence e LEFT JOIN assistant_answer_corrections c ON c.turn_id=e.turn_id LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT c.user_id,c.purpose,c.version,c.credential,c.enabled,c.test_state,c.dimensions,j.job_kind,j.job_id,j.config_version,a.attempt_id,a.state,a.input_tokens,a.output_tokens,a.provider_usage FROM personal_model_configs c LEFT JOIN personal_model_job_bindings j ON FALSE LEFT JOIN personal_model_attempts a ON FALSE LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT d.user_id,d.class_id,d.sources,d.criteria,d.version,d.publish_request,a.expected_version,a.deadline_at FROM teacher_instruction_drafts d LEFT JOIN teacher_instruction_attempts a ON a.draft_id=d.id LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT id,user_id,class_id,submission_id,publication_version,criterion_id,reference_answer,review_rule,student_answer,state,result,generation_attempt,assessment_attempt,answer_request,deadline_at FROM student_review_rechecks LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT n.class_id,n.parent_id,n.active,n.version,l.kind,l.content_id,l.node_id,l.version,p.user_id,p.node_id,p.sources,p.skill_ids,p.version FROM classroom_course_nodes n LEFT JOIN classroom_course_links l ON FALSE LEFT JOIN assistant_context_presets p ON FALSE LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT p.id,p.user_id,p.class_id,p.name,p.body,p.upload_digest,s.assignment_id,s.class_id,s.subject,t.assignment_id,t.class_id,t.assignment_version,t.rubric_version,t.criterion_id,t.topic
FROM assistant_personal_materials p LEFT JOIN learning_assignment_subjects s ON FALSE LEFT JOIN learning_criterion_topics t ON FALSE LIMIT 0`)
	if err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT d.teacher_id,d.version,d.body,d.publish_key,a.class_id,r.student_id,o.publication_version,o.criterion_id,o.rubric_version,
g.draft_id,g.expected_version,g.request_id,g.attempt_id,g.state,g.suggestion FROM practice_drafts d LEFT JOIN practice_assignments a ON FALSE
LEFT JOIN practice_recipients r ON FALSE LEFT JOIN practice_origins o ON FALSE LEFT JOIN practice_generation_attempts g ON FALSE LIMIT 0`)
	if err != nil {
		return err
	}
	return rows.Close()
}

// Require the same active class, user, and server-resolved session even if
// permission changes between authentication and the database operation.
const active = `EXISTS (SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
JOIN class_memberships m ON m.user_id=s.user_id AND m.class_id=s.class_id
JOIN classes cl ON cl.id=s.class_id
WHERE s.id=? AND s.user_id=? AND s.class_id=? AND s.version=? AND NOT s.revoked
AND s.refresh_expires>UTC_TIMESTAMP(3) AND s.security_version=u.security_version
AND u.enabled AND m.active AND cl.active)`

func access(p identity.Principal, id string) []any {
	return []any{id, p.UserID, p.ClassID, p.SessionID, p.UserID, p.ClassID, p.SessionVersion}
}

const owned = "c.id=? AND c.user_id=? AND c.class_id=? AND " + active

func readError(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrNotFound
	}
	return err
}

func (s Store) Create(ctx context.Context, p identity.Principal) (string, error) {
	result, err := s.DB.ExecContext(ctx, "INSERT INTO assistant_conversations(user_id,class_id) SELECT ?,? WHERE "+active,
		p.UserID, p.ClassID, p.SessionID, p.UserID, p.ClassID, p.SessionVersion)
	if err != nil {
		return "", err
	}
	id, err := result.LastInsertId()
	if err != nil || id == 0 {
		return "", identity.ErrForbidden
	}
	return strconv.FormatInt(id, 10), nil
}

func (s Store) Owns(ctx context.Context, p identity.Principal, id string) error {
	var one int
	err := s.DB.QueryRowContext(ctx, "SELECT 1 FROM assistant_conversations c WHERE "+owned, access(p, id)...).Scan(&one)
	return readError(err)
}

const turnFields = "t.id,t.conversation_id,t.status,t.body,t.last_seq,t.version,t.error_code,t.updated_at,t.attempt_id,t.deadline_at"
const turnOwner = " FROM assistant_turns t JOIN assistant_conversations c ON t.conversation_id=c.id WHERE " + owned

func scanTurn(row *sql.Row) (out Turn, err error) {
	var code sql.NullString
	var updated time.Time
	err = row.Scan(&out.ID, &out.ConversationID, &out.Status, &out.Text, &out.LastSeq, &out.Version, &code, &updated, &out.Attempt, &out.Deadline)
	out.UpdatedAt = updated.UTC().Format("2006-01-02T15:04:05.000Z")
	if code.Valid {
		out.Error = FailureFor(code.String)
	}
	return out, readError(err)
}

func (s Store) Begin(ctx context.Context, p identity.Principal, id, key, content string, capacity bool, refs ...classscope.Reference) (Turn, bool, error) {
	return s.BeginWithMistake(ctx, p, id, key, content, capacity, nil, refs...)
}

func (s Store) BeginWithMistake(ctx context.Context, p identity.Principal, id, key, content string, capacity bool, source *MistakeSource, refs ...classscope.Reference) (Turn, bool, error) {
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return Turn{}, false, err
	}
	defer tx.Rollback()
	var one int
	if err = tx.QueryRowContext(ctx, "SELECT 1 FROM assistant_conversations c WHERE "+owned+" FOR UPDATE", access(p, id)...).Scan(&one); err != nil {
		return Turn{}, false, readError(err)
	}
	digest := sha256.Sum256([]byte(content))
	if len(refs) > 0 {
		encoded, err := json.Marshal(refs)
		if err != nil {
			return Turn{}, false, err
		}
		digest = sha256.Sum256([]byte(content + "\x00" + string(encoded)))
	}
	if source != nil {
		encoded, err := json.Marshal(source)
		if err != nil {
			return Turn{}, false, err
		}
		digest = sha256.Sum256(append(digest[:], encoded...))
	}
	var equal bool
	var turnID string
	err = tx.QueryRowContext(ctx, "SELECT id,message_digest=? FROM assistant_turns WHERE conversation_id=? AND client_message_id=?", digest[:], id, key).Scan(&turnID, &equal)
	if err == nil {
		if !equal {
			return Turn{}, false, ErrMessageConflict
		}
		turn, err := scanTurn(tx.QueryRowContext(ctx, "SELECT "+turnFields+" FROM assistant_turns t WHERE t.id=?", turnID))
		return turn, false, err
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return Turn{}, false, err
	}
	if !capacity {
		return Turn{}, false, ErrCapacity
	}
	var attempt [16]byte
	if _, err = rand.Read(attempt[:]); err != nil {
		return Turn{}, false, err
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO assistant_turns
(conversation_id,client_message_id,message_digest,attempt_id,status,body,deadline_at,updated_at)
VALUES (?,?,?,?,'generating','',TIMESTAMPADD(SECOND,60,UTC_TIMESTAMP(3)),UTC_TIMESTAMP(3))`, id, key, digest[:], hex.EncodeToString(attempt[:]))
	if err != nil {
		return Turn{}, false, err
	}
	rowID, err := result.LastInsertId()
	if err != nil {
		return Turn{}, false, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO assistant_questions(turn_id,question) VALUES (?,?)", rowID, content); err != nil {
		return Turn{}, false, err
	}
	turn, err := scanTurn(tx.QueryRowContext(ctx, "SELECT "+turnFields+" FROM assistant_turns t WHERE t.id=?", rowID))
	if err != nil {
		return Turn{}, false, err
	}
	if err = tx.Commit(); err != nil {
		return Turn{}, false, err
	}
	return turn, true, nil
}

func (s Store) Get(ctx context.Context, p identity.Principal, id, turn string) (Turn, error) {
	args := append(access(p, id), turn)
	read := func() (Turn, error) {
		return scanTurn(s.DB.QueryRowContext(ctx, "SELECT "+turnFields+turnOwner+" AND t.id=?", args...))
	}
	out, err := read()
	if err == nil && out.Status == "generating" && !out.Deadline.After(time.Now().UTC()) {
		if _, err = s.DB.ExecContext(ctx, `UPDATE assistant_turns SET status=IF(last_seq>0,'partial','failed'),
error_code='STREAM_INTERRUPTED',version=version+1,updated_at=UTC_TIMESTAMP(3)
WHERE id=? AND status='generating' AND deadline_at<=UTC_TIMESTAMP(3)`, out.ID); err == nil {
			return read()
		}
	}
	return out, err
}

func (s Store) Append(ctx context.Context, p identity.Principal, turn Turn, seq int, text string) (bool, error) {
	args := append([]any{text, seq}, access(p, turn.ConversationID)...)
	args = append(args, turn.ID, seq-1)
	result, err := s.DB.ExecContext(ctx, `UPDATE assistant_turns t JOIN assistant_conversations c ON t.conversation_id=c.id
SET t.body=CONCAT(t.body,?),t.last_seq=?,t.version=t.version+1,t.updated_at=UTC_TIMESTAMP(3) WHERE `+owned+
		" AND t.id=? AND t.status='generating' AND t.last_seq=? AND t.deadline_at>UTC_TIMESTAMP(3)", args...)
	return changed(result, err)
}

func changed(result sql.Result, err error) (bool, error) {
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n == 1, err
}

func (s Store) End(ctx context.Context, id, code string) (Turn, error) {
	_, err := s.DB.ExecContext(ctx, `UPDATE assistant_turns SET status=IF(?='' AND last_seq>0 AND deadline_at>UTC_TIMESTAMP(3),'completed',IF(last_seq>0,'partial','failed')),
error_code=CASE WHEN ?='' AND last_seq>0 AND deadline_at>UTC_TIMESTAMP(3) THEN NULL
WHEN deadline_at<=UTC_TIMESTAMP(3) THEN 'UPSTREAM_TIMEOUT' ELSE COALESCE(NULLIF(?,''),'GENERATION_FAILED') END,
version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND status='generating'`, code, code, code, id)
	if err != nil {
		return Turn{}, err
	}
	return scanTurn(s.DB.QueryRowContext(ctx, "SELECT "+turnFields+" FROM assistant_turns t WHERE t.id=?", id))
}

func (s Store) Cancel(ctx context.Context, p identity.Principal, id, turn string) (bool, error) {
	args := append(access(p, id), turn)
	result, err := s.DB.ExecContext(ctx, `UPDATE assistant_turns t JOIN assistant_conversations c ON t.conversation_id=c.id
SET t.status='cancelled',t.error_code='CANCELLED',t.version=t.version+1,t.updated_at=UTC_TIMESTAMP(3) WHERE `+owned+
		" AND t.id=? AND t.status='generating' AND t.deadline_at>UTC_TIMESTAMP(3)", args...)
	if ok, err := changed(result, err); err != nil || ok {
		return ok, err
	}
	out, err := s.Get(ctx, p, id, turn)
	if err != nil || out.Status == "cancelled" {
		return false, err
	}
	return false, ErrTurnTerminal
}
