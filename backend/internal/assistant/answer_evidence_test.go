package assistant

import (
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"strings"
	"testing"
)

func TestEvidenceSourceBoundsAndIdentity(t *testing.T) {
	source := EvidenceSource{Label: "资料1", Kind: "class_material", Name: "课堂资料", Text: "原文", Version: "1", Citation: &materials.Citation{MaterialID: "1", ChunkID: "2", MaterialVersion: 1, Title: "课堂资料", CharStart: 0, CharEnd: 2, Quote: "原文", URL: "/api/v1/materials/1"}}
	if !evidenceValid([]EvidenceSource{source}) || !evidenceValid([]EvidenceSource{}) {
		t.Fatal("valid source refused")
	}
	cases := []EvidenceSource{source, source, source, source}
	cases[0].Label = "资料2"
	cases[1].Text = "编造"
	cases[2].Unavailable = true
	cases[3].Version = "2"
	for _, bad := range cases {
		if evidenceValid([]EvidenceSource{bad}) {
			t.Fatal("corrupt identity accepted")
		}
	}
	file := EvidenceSource{Label: "资料1", Kind: "personal_file", Name: "笔记.txt", Text: "私有正文", Version: strings.Repeat("a", 64)}
	if !evidenceValid([]EvidenceSource{file}) {
		t.Fatal("file refused")
	}
	file.Version = "unknown"
	if evidenceValid([]EvidenceSource{file}) {
		t.Fatal("unversioned file accepted")
	}
}
