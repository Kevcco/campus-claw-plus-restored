// Package sourceepoch maintains semantic freshness inside source publish TXs.
// Schema9 composition alone enables callers; schema8 never queries this table.
package sourceepoch

import (
	"context"
	"database/sql"
	"errors"
)

var ErrState = errors.New("semantic source epoch unavailable")

// Lock precedes document/head locks in every schema9 publishing transaction.
// Index head publication must use the same class-epoch first lock order.
func Lock(ctx context.Context, tx *sql.Tx, class uint64) error {
	if tx == nil || class == 0 {
		return ErrState
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO semantic_source_epochs(class_id,source_epoch) VALUES(?,0) ON DUPLICATE KEY UPDATE class_id=class_id", class); err != nil {
		return ErrState
	}
	var epoch uint64
	if tx.QueryRowContext(ctx, "SELECT source_epoch FROM semantic_source_epochs WHERE class_id=? FOR UPDATE", class).Scan(&epoch) != nil {
		return ErrState
	}
	return nil
}

// Advance is committed or rolled back with the exact body/chunks/head/receipt.
// A missing lock row, overflow, SQL error or canceled TX never becomes success.
func Advance(ctx context.Context, tx *sql.Tx, class uint64) error {
	if tx == nil || class == 0 {
		return ErrState
	}
	r, err := tx.ExecContext(ctx, "UPDATE semantic_source_epochs SET source_epoch=source_epoch+1 WHERE class_id=?", class)
	if err != nil {
		return ErrState
	}
	n, err := r.RowsAffected()
	if err != nil || n != 1 {
		return ErrState
	}
	return nil
}
