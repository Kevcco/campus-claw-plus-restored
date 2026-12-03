// Package publicaudit persists public request audit events and durable recovery alerts.
package publicaudit

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"
)

type Store struct {
	DB  *sql.DB
	Log *slog.Logger
}

type Event struct {
	RequestID, Actor, Class, Action, Object, ObjectID, Result string
	Duration                                                  int64
	Created                                                   time.Time
}

const columns = "request_id,actor_id,class_id,action,object_type,object_id,result,duration_ms,created_at"
const values = "?,NULLIF(?,''),NULLIF(?,''),?,?,NULLIF(?,''),?,?,?"
const insertEvent = "INSERT INTO delivery_audit (" + columns + ") VALUES (" + values + ")"

func (e Event) args() []any {
	return []any{e.RequestID, e.Actor, e.Class, e.Action, e.Object, e.ObjectID, e.Result, e.Duration, e.Created}
}

func (s *Store) Check(ctx context.Context) error {
	for _, q := range []string{"SELECT audit_id," + columns + " FROM delivery_audit LIMIT 0", "SELECT " + columns + ",retries,retry_at,recovered_at FROM delivery_audit_alert LIMIT 0"} {
		rows, err := s.DB.QueryContext(ctx, q)
		if err != nil {
			return err
		}
		if err = rows.Close(); err != nil {
			return err
		}
	}
	var one int
	return s.DB.QueryRowContext(ctx, "SELECT id FROM delivery_audit_guard WHERE id=1").Scan(&one)
}

func (s *Store) enqueue(ctx context.Context, e Event) error {
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var guard, count int
	if err = tx.QueryRowContext(ctx, "SELECT id FROM delivery_audit_guard WHERE id=1 FOR UPDATE").Scan(&guard); err != nil {
		return err
	}
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM delivery_audit_alert WHERE recovered_at IS NULL").Scan(&count); err != nil {
		return err
	}
	if count >= 4096 {
		return errors.New("public audit recovery queue full")
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO delivery_audit_alert ("+columns+",retry_at) VALUES ("+values+",UTC_TIMESTAMP(3))", e.args()...)
	if err != nil {
		return err
	}
	return tx.Commit()
}

// Complete runs before the response body is released. A failed or ambiguous
// primary insert is recoverable by its server-issued unique request ID.
func (s *Store) Complete(parent context.Context, e Event, allowDeferred bool) bool {
	ctx, cancel := context.WithTimeout(parent, 500*time.Millisecond)
	_, err := s.DB.ExecContext(ctx, insertEvent, e.args()...)
	cancel()
	if err == nil {
		return true
	}
	ctx, cancel = context.WithTimeout(parent, 500*time.Millisecond)
	defer cancel()
	if !allowDeferred {
		e.Result = "error"
	}
	if err = s.enqueue(ctx, e); err != nil {
		s.Log.Error("audit alert storage unavailable", "module", "public_audit", "request_id", e.RequestID)
		return false
	}
	s.Log.Warn("audit persistence deferred", "module", "public_audit", "request_id", e.RequestID)
	return allowDeferred
}

func (s *Store) recoverOne(ctx context.Context) (bool, error) {
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var id string
	err = tx.QueryRowContext(ctx, "SELECT request_id FROM delivery_audit_alert WHERE recovered_at IS NULL AND retry_at<=UTC_TIMESTAMP(3) ORDER BY retry_at,request_id LIMIT 1 FOR UPDATE SKIP LOCKED").Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	// An ambiguous original commit can already exist. The unique key makes a
	// replay harmless, while the original result (including a committed write)
	// takes precedence over a later transport error.
	_, err = tx.ExecContext(ctx, "INSERT INTO delivery_audit ("+columns+") SELECT "+columns+" FROM delivery_audit_alert WHERE request_id=? ON DUPLICATE KEY UPDATE audit_id=delivery_audit.audit_id", id)
	if err != nil {
		_, err = tx.ExecContext(ctx, "UPDATE delivery_audit_alert SET retry_at=TIMESTAMPADD(SECOND,LEAST(60,1 << LEAST(retries,6)),UTC_TIMESTAMP(3)),retries=retries+1 WHERE request_id=?", id)
		if err != nil {
			return false, err
		}
		return true, tx.Commit()
	}
	_, err = tx.ExecContext(ctx, "UPDATE delivery_audit_alert SET recovered_at=UTC_TIMESTAMP(3) WHERE request_id=?", id)
	if err != nil {
		return false, err
	}
	if err = tx.Commit(); err != nil {
		return false, err
	}
	s.Log.Info("audit persistence recovered", "module", "public_audit", "request_id", id)
	return true, nil
}
func (s *Store) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for i := 0; i < 32; i++ {
				attempt, cancel := context.WithTimeout(ctx, time.Second)
				found, err := s.recoverOne(attempt)
				cancel()
				if err != nil || !found {
					break
				}
			}
		}
	}
}
