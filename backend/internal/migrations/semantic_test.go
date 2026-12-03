package migrations

import (
	"strings"
	"testing"
)

func TestSemanticPreparedSnapshotAndDefaultBoundary(t *testing.T) {
	all, err := semanticDefinitions()
	if err != nil || len(all) != 11 || verifyFiles() != nil || Target != 9 {
		t.Fatal("prepared9 cannot activate default9 or change the exact snapshot")
	}
	base := all["semantic_index_jobs"]
	for _, pair := range [][2]string{{"STORED", "VIRTUAL"}, {"`active_class`", "`wrong_class`"}, {"utf8mb4_0900_bin", "utf8mb4_0900_ai_ci"}, {"bigint unsigned", "bigint"}} {
		bad := strings.ReplaceAll(base, pair[0], pair[1])
		if bad == base || canonicalDocumentDefinition(bad) == canonicalDocumentDefinition(base) {
			t.Fatal("semantic definition difference hidden", pair[0])
		}
	}
	artifact := all["semantic_vector_artifacts"]
	bad := strings.ReplaceAll(artifact, "16384", "8192")
	if bad == artifact || canonicalDocumentDefinition(bad) == canonicalDocumentDefinition(artifact) {
		t.Fatal("vector CHECK changed")
	}
}
