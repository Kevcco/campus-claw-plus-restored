//go:build ocrmigration && semanticmigration

package ocrmigration

import (
	"context"
	"os"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
)

// DI-SC-15/22: the actual populated schema8 source is backed up before9.
// Reuse genuine OCR bytes/reviews, old202 and image-original assertions.
func TestSemanticBackupFixture(t *testing.T) {
	stage := os.Getenv("SEMANTIC_BACKUP_STAGE")
	if stage != "upgrade9" && stage != "source9" && stage != "restored9" {
		t.Fatal("explicit semantic backup stage")
	}
	name := "ocr_migration_backup"
	if stage == "restored9" {
		name = "ocr_semantic_migration_restore9"
	}
	db := connection(t, name, false)
	e := migrations.Executor{DB: db, Database: name}
	ctx := context.Background()
	if stage == "upgrade9" {
		if e.Check(ctx, 8) != nil {
			t.Fatal("actual source8 required")
		}
		checkReviewed7(t, db)
		if err := e.Up(ctx, 9); err != nil {
			t.Fatal(err)
		}
		execSQL(t, db, "INSERT INTO semantic_profiles VALUES(UNHEX(REPEAT('a',64)),JSON_OBJECT('fixture',true),4096)")
	}
	if e.Check(ctx, 9) != nil || e.Check(ctx, 8) == nil {
		t.Fatal("exact retained source9")
	}
	checkReviewed7(t, db)
	imageOriginal(t, db, 92, "png", "original.png", false)
	imageOriginal(t, db, 93, "jpeg", "original.jpg", false)
	var count int
	if db.QueryRow("SELECT COUNT(*) FROM semantic_profiles").Scan(&count) != nil || count != 1 {
		t.Fatal("upgraded9 data was lost during separate restore")
	}
	t.Log("SEMANTIC_BACKUP_STAGE " + stage + " passed")
}
