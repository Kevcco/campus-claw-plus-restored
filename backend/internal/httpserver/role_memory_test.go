package httpserver

import "testing"

func TestARTeacherClassDifficultyNeverBecomesPersonalMemory(t *testing.T) {
	question := "我不会面积单位换算，请记住"
	for _, role := range []string{"teacher", "admin", "", "student"} {
		if got := learnerRoleMemoryEvidence(role, question, "我不会面积单位换算"); got != (role == "student") {
			t.Fatalf("role %q memory permitted = %v", role, got)
		}
	}
	if learnerRoleMemoryEvidence("student", "同学不会面积单位换算", "同学不会面积单位换算") {
		t.Fatal("a peer's difficulty cannot become personal memory")
	}
}
