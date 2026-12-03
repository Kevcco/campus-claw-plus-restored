package assistant

import (
	"strings"
	"testing"
)

func TestImportedSkillLimits(t *testing.T) {
	p := DefaultProfile()
	p.Skills = []PersonalItem{{Name: "完整技能", Value: strings.Repeat("讲", 12000), Enabled: true}}
	if !p.Valid() {
		t.Fatal("valid full skill rejected")
	}
	p.Skills = append(p.Skills, PersonalItem{Name: "备用", Value: "说明", Enabled: false})
	if !p.Valid() {
		t.Fatal("unequipped skill counted as active")
	}
	p.Skills[1].Enabled = true
	if p.Valid() {
		t.Fatal("active context overflow accepted")
	}
	p.Skills[1].Enabled = false
	p.Skills[0].Value += "多"
	if p.Valid() {
		t.Fatal("oversized imported skill accepted")
	}
}
