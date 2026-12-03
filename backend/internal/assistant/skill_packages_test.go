package assistant

import (
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"strings"
	"testing"
)

func TestSkillPackageVersionPinAndLegacy(t *testing.T) {
	p := identity.Principal{UserID: "1", ClassID: "1"}
	old := legacySkills(Profile{Skills: []PersonalItem{{Name: "旧技能", Value: "原说明", Enabled: true}}}, p)
	copyOf := func() Profile {
		v := old
		v.Skills = append([]PersonalItem{}, old.Skills...)
		meta := *v.Skills[0].Package
		v.Skills[0].Package = &meta
		return v
	}
	v := copyOf()
	v.Skills[0].Value = "新说明"
	got, snaps, err := prepareSkills(old, v, p)
	if err != nil || got.Skills[0].Package.Version != 2 || got.Skills[0].Package.Equipped != 1 || len(snaps) != 2 || snaps[0].Value != "原说明" {
		t.Fatalf("edit changed equipped revision: %#v %v", got, err)
	}
	v = got
	v.Skills = append([]PersonalItem{}, got.Skills...)
	meta := *got.Skills[0].Package
	meta.Equipped = 2
	v.Skills[0].Package = &meta
	next, _, err := prepareSkills(got, v, p)
	if err != nil || next.Skills[0].Package.Version != 2 || next.Skills[0].Package.Equipped != 2 {
		t.Fatal("explicit equipment upgrade failed", err)
	}
	v = copyOf()
	v.Skills[0].Package = nil
	compatible, _, err := prepareSkills(old, v, p)
	if err != nil || compatible.Skills[0].Package.ID != old.Skills[0].Package.ID || compatible.Skills[0].Value != "原说明" {
		t.Fatal("legacy client lost identity")
	}
	v = copyOf()
	v.Skills[0].Package.ID = strings.Repeat("f", 32)
	if _, _, err = prepareSkills(old, v, p); err == nil {
		t.Fatal("unowned ID accepted")
	}
	v = copyOf()
	v.Skills[0].Package.Version = 3
	if _, _, err = prepareSkills(old, v, p); err == nil {
		t.Fatal("stale revision accepted")
	}
	peer := legacySkills(Profile{Skills: []PersonalItem{{Name: "旧技能", Value: "原说明"}}}, identity.Principal{UserID: "2", ClassID: "1"})
	if peer.Skills[0].Package.ID == old.Skills[0].Package.ID {
		t.Fatal("legacy IDs cross owner")
	}
}

func TestSkillPackageResourceBoundary(t *testing.T) {
	for _, name := range []string{"../x.md", "/x.md", "a/../x.md", "a\\x.md", "a:x.md", "script.py", "x.zip"} {
		if (SkillPackage{Resources: []SkillResource{{Path: name, Text: "x"}}}).Valid() {
			t.Fatalf("unsafe resource %q", name)
		}
	}
	if (SkillPackage{Resources: []SkillResource{{Path: "x.md", Text: strings.Repeat("x", 65537)}}}).Valid() {
		t.Fatal("oversized resource accepted")
	}
	if (SkillPackage{Resources: []SkillResource{{Path: "x.md", Text: "a"}, {Path: "x.md", Text: "b"}}}).Valid() {
		t.Fatal("duplicate resource accepted")
	}
	v := PersonalItem{Name: "复习卡片", Value: "按原文回答", Package: &SkillPackage{Description: "总结资料", Resources: []SkillResource{{Path: "notes.md", Text: "资料"}}}}
	if !v.Package.Valid() || !skillRelevant(v, "总结资料") || skillRelevant(v, "今天好") || len([]rune(SkillContext(v, 4))) != 4 {
		t.Fatal("relevance or context bound")
	}
}

func TestRoleDefaults(t *testing.T) {
	for _, role := range []string{"student", "teacher"} {
		p := legacySkills(defaultProfileForRole(role), identity.Principal{UserID: "1", ClassID: "1", Role: role})
		want := 3
		if role == "teacher" {
			want = 4
		}
		if !p.Valid() || len(p.Skills) != want {
			t.Fatal("role defaults", role)
		}
	}
}

func TestSkillDependenciesCannotGrantTools(t *testing.T) {
	skill := PersonalItem{Package: &SkillPackage{RequiredTools: []string{"convert_length"}}}
	if SkillToolsReady(skill, nil) || SkillToolsReady(skill, []PersonalItem{{Value: "http://mcp-addon-units:8090/mcp#convert_length", Enabled: false}}) {
		t.Fatal("dependency granted tool")
	}
	if !SkillToolsReady(skill, []PersonalItem{{Value: "http://mcp-addon-units:8090/mcp#convert_length", Enabled: true}}) {
		t.Fatal("explicit equipment not resolved")
	}
}
