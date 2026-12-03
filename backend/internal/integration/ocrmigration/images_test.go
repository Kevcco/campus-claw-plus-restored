//go:build ocrmigration

package ocrmigration

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"regexp"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
)

func disposableImageConnection(t *testing.T, name string) *sql.DB {
	t.Helper()
	if !regexp.MustCompile(`^ocr_image_migration_(from[067]|dirty_(false|true)|empty)$`).MatchString(name) {
		t.Fatal("unexpected disposable image database")
	}
	db := connection(t, name, true)
	// Each scenario owns its database. Release its tables before the next
	// baseline suite, rather than accumulating unrelated test databases in the
	// bounded MySQL instance. Backup source/restore databases never enter here.
	t.Cleanup(func() {
		if _, err := db.Exec("DROP DATABASE `" + name + "`"); err != nil {
			t.Error("dispose owned image scenario", err)
		}
	})
	return db
}

func TestImageMigration8FreshAndUpgrade(t *testing.T) {
	ctx := context.Background()
	for _, from := range []int{0, 6, 7} {
		name := fmt.Sprintf("ocr_image_migration_from%d", from)
		db := disposableImageConnection(t, name)
		e := migrations.Executor{DB: db, Database: name}
		if from > 0 {
			if err := e.Up(ctx, from); err != nil {
				t.Fatal(err)
			}
			seed6(t, db)
		}
		if err := e.Up(ctx, 8); err != nil {
			t.Fatal("up8", err)
		}
		if e.Up(ctx, 8) != nil || e.Check(ctx, 8) != nil || e.Check(ctx, 7) == nil || migrations.Target != 9 {
			t.Fatal("exact prepared8 boundary")
		}
		var count int
		if db.QueryRow("SELECT COUNT(*) FROM identity_migration_checksums").Scan(&count) != nil || count != 8 {
			t.Fatal("history8")
		}
		if from > 0 {
			check6Data(t, db)
		}
	}
}

func TestImageMigration8AtomicInterruptionAndRepair(t *testing.T) {
	ctx := context.Background()
	for _, after := range []bool{false, true} {
		name := fmt.Sprintf("ocr_image_migration_dirty_%v", after)
		db := disposableImageConnection(t, name)
		e := migrations.Executor{DB: db, Database: name}
		if e.Up(ctx, 7) != nil {
			t.Fatal("up7")
		}
		seed6(t, db)
		if after {
			e.AfterDDL = func(v, step int) error {
				if v == 8 && step == 1 {
					return errors.New("controlled atomic ALTER interruption")
				}
				return nil
			}
			if e.Up(ctx, 8) == nil {
				t.Fatal("interrupted ALTER must fail")
			}
			e.AfterDDL = nil
		} else {
			execSQL(t, db, "UPDATE schema_migrations SET version=8,dirty=1")
		}
		if e.Check(ctx, 8) == nil || e.Up(ctx, 8) == nil {
			t.Fatal("dirty8 accepted")
		}
		// Neither a third format state nor old-table drift can be force-cleaned.
		execSQL(t, db, "ALTER TABLE documents MODIFY title VARCHAR(201) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL")
		if e.Repair(ctx, 8) == nil {
			t.Fatal("drift repaired")
		}
		var dirty bool
		if db.QueryRow("SELECT dirty FROM schema_migrations").Scan(&dirty) != nil || !dirty {
			t.Fatal("dirty cleared on drift")
		}
		execSQL(t, db, "ALTER TABLE documents MODIFY title VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL")
		if err := e.Repair(ctx, 8); err != nil {
			t.Fatal("explicit repair before7/after8", err)
		}
		if e.Check(ctx, 8) != nil || e.Repair(ctx, 8) != nil {
			t.Fatal("repaired8")
		}
		check6Data(t, db)
		execSQL(t, db, "ALTER TABLE documents ALTER CHECK ck_document_state NOT ENFORCED")
		if e.Check(ctx, 8) == nil || e.Repair(ctx, 8) == nil {
			t.Fatal("disabled image constraints accepted")
		}
		execSQL(t, db, "ALTER TABLE documents ALTER CHECK ck_document_state ENFORCED")
		if e.Check(ctx, 8) != nil {
			t.Fatal("restored constraint")
		}
		execSQL(t, db, "UPDATE identity_migration_checksums SET up_sha256=REPEAT('0',64) WHERE version=7")
		if e.Check(ctx, 8) == nil || e.Repair(ctx, 8) == nil {
			t.Fatal("old history changed")
		}
	}
}

func TestImageMigration8EmptyReverseStaysDirty(t *testing.T) {
	ctx := context.Background()
	name := "ocr_image_migration_empty"
	db := disposableImageConnection(t, name)
	e := migrations.Executor{DB: db, Database: name}
	if e.Up(ctx, 8) != nil {
		t.Fatal("up8")
	}
	seed6(t, db)
	if e.DownEmptyImagesForTest(ctx, name) == nil || e.Check(ctx, 8) != nil {
		t.Fatal("nonempty Document reverse accepted")
	}
	for _, table := range []string{"document_idempotency", "document_chunks", "document_locations", "document_parse_jobs", "documents"} {
		execSQL(t, db, "DELETE FROM "+table)
	}
	if e.DownEmptyImagesForTest(ctx, "wrong") == nil {
		t.Fatal("missing explicit confirmation")
	}
	if err := e.DownEmptyImagesForTest(ctx, name); err != nil {
		t.Fatal("empty reverse", err)
	}
	if e.Structure(ctx, 7) != nil || e.Check(ctx, 7) == nil || e.Check(ctx, 8) == nil || e.Up(ctx, 8) == nil {
		t.Fatal("test reverse pretended operational rollback")
	}
}

func imageOriginal(t *testing.T, db *sql.DB, id int, format, file string, create bool) {
	t.Helper()
	raw, err := os.ReadFile("/fixtures/" + file)
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(raw)
	if create {
		execSQL(t, db, "INSERT INTO documents(id,class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,body,page_count,attempts,created_at,updated_at) VALUES(?,1,1,'真实图片原件',?,1,'needs_ocr',?,?,?,NULL,1,0,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))", id, format, raw, digest[:], len(raw))
	}
	var stored, storedDigest []byte
	var version, pages, attempts, size int
	var gotFormat, status string
	var body sql.NullString
	if db.QueryRow("SELECT original_bytes,original_digest,version,format,status,size_bytes,body,page_count,attempts FROM documents WHERE id=?", id).Scan(&stored, &storedDigest, &version, &gotFormat, &status, &size, &body, &pages, &attempts) != nil || !bytes.Equal(stored, raw) || !bytes.Equal(storedDigest, digest[:]) || version != 1 || gotFormat != format || status != "needs_ocr" || size != len(raw) || body.Valid || pages != 1 || attempts != 0 {
		t.Fatal("image original metadata/bytes changed")
	}
	var jobs int
	if db.QueryRow("SELECT COUNT(*) FROM document_parse_jobs WHERE document_id=?", id).Scan(&jobs) != nil || jobs != 0 {
		t.Fatal("fake image parse job")
	}
}

func checkReviewed7(t *testing.T, db *sql.DB) {
	t.Helper()
	check6Data(t, db)
	p := identity.Principal{UserID: "1", ClassID: "1", Role: "teacher", SessionID: "trusted-image-backup-fixture"}
	s := &ocrreview.Store{DB: db}
	got, err := s.ReadSource(context.Background(), p, "91")
	want, readErr := os.ReadFile("/fixtures/actual-source.json")
	if err != nil || readErr != nil || !bytes.Equal(got, want) {
		t.Fatal("old raw OCR source changed", err)
	}
	review, err := s.Read(context.Background(), p, "91", 2)
	if err != nil || review.Revision != 2 {
		t.Fatal("old review changed", err)
	}
	var receipt []byte
	if db.QueryRow("SELECT response_bytes FROM document_ocr_review_keys").Scan(&receipt) != nil || string(receipt) != `{"document_id":"91","revision":2,"status":"ready"}` {
		t.Fatal("old review receipt changed")
	}
}

func TestImageBackupFixture(t *testing.T) {
	stage := os.Getenv("IMAGE_BACKUP_STAGE")
	if stage == "" {
		t.Fatal("explicit image backup stage required")
	}
	name := "ocr_migration_backup"
	if stage == "restored8" {
		name = "ocr_image_migration_restore8"
	}
	db := connection(t, name, false)
	e := migrations.Executor{DB: db, Database: name}
	ctx := context.Background()
	if stage == "upgrade8" {
		if e.Check(ctx, 7) != nil {
			t.Fatal("source7")
		}
		checkReviewed7(t, db)
		if err := e.Up(ctx, 8); err != nil {
			t.Fatal("upgrade8", err)
		}
		imageOriginal(t, db, 92, "png", "original.png", true)
		imageOriginal(t, db, 93, "jpeg", "original.jpg", true)
	} else if stage != "restored8" && stage != "source8" {
		t.Fatal("unknown stage")
	}
	if e.Check(ctx, 8) != nil || e.Check(ctx, 7) == nil || e.Check(ctx, 6) == nil {
		t.Fatal("exact8 restored/source")
	}
	checkReviewed7(t, db)
	imageOriginal(t, db, 92, "png", "original.png", false)
	imageOriginal(t, db, 93, "jpeg", "original.jpg", false)
	t.Log("IMAGE_BACKUP_STAGE " + stage + " passed")
}
