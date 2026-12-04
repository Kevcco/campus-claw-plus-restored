package migrations

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
	"testing"
)

func TestImageOriginalSnapshotAndProductionBoundary(t *testing.T) {
	if verifyFiles() != nil || Target != 9 {
		t.Fatal("default image migration8 must preserve immutable checksums")
	}
	raw, e := files.ReadFile("image-original-structure.json")
	if e != nil {
		t.Fatal(e)
	}
	digest := sha256.Sum256(raw)
	if hex.EncodeToString(digest[:]) != imageOriginalStructureSHA {
		t.Fatal("image snapshot changed")
	}
	var tables map[string]string
	if json.Unmarshal(raw, &tables) != nil || len(tables) != 1 {
		t.Fatal("exact image snapshot")
	}
	base := tables["documents"]
	for _, change := range [][2]string{{"'png','jpeg'", "'png'"}, {"(`attempts` = 0)", "(`attempts` = 1)"}, {"(`page_count` is not null)", "true"}, {"utf8mb4_0900_bin", "utf8mb4_0900_ai_ci"}, {"ENFORCED", "NOT ENFORCED"}} {
		changed := strings.ReplaceAll(base, change[0], change[1])
		if change[0] == "ENFORCED" && changed == base {
			continue // Enforced CHECK is the MySQL default and is omitted in SHOW CREATE.
		}
		if changed == base || canonicalDocumentDefinition(changed) == canonicalDocumentDefinition(base) {
			t.Fatal("image constraint mutation hidden", change)
		}
	}
}
