package httpserver

import (
	"reflect"
	"testing"
)

// AE-01/02: malformed model selections cannot load an unauthorized skill or
// prevent an otherwise valid memory request from continuing.
func TestPlannerSkillSelectionFailsClosedWithoutAbortingAnswer(t *testing.T) {
	catalogue := []map[string]any{{"id": "a"}, {"id": "b"}, {"id": "c"}, {"id": "d"}}
	for _, tc := range []struct {
		name     string
		in, want []string
		omitted  int
	}{
		{"exact", []string{"b", "a"}, []string{"b", "a"}, 0},
		{"invented disabled and repeated", []string{"other-user", "a", "a", "disabled", "b"}, []string{"a", "b"}, 3},
		{"bounded", []string{"a", "b", "c", "d"}, []string{"a", "b", "c"}, 1},
		{"no valid skill still answers", []string{"S2", ""}, []string{}, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, n := plannerSkillSelection(tc.in, catalogue)
			if !reflect.DeepEqual(got, tc.want) || n != tc.omitted {
				t.Fatalf("got %v/%d want %v/%d", got, n, tc.want, tc.omitted)
			}
		})
	}
}

func TestMemoryEvidenceBelongsToLearner(t *testing.T) {
	for _, tc := range []struct {
		name, question, evidence string
		want                     bool
	}{
		{"own difficulty", "我不会面积单位换算，请记住", "我不会面积单位换算", true},
		{"natural self report", "请记住：我学习三角函数时经常把π弧度当作90度。", "我学习三角函数时经常把π弧度当作90度", true},
		{"self report across comma", "我正在学习单位换算，经常把厘米换成米时的小数点位置弄错。", "我正在学习单位换算，经常把厘米换成米时的小数点位置弄错", true},
		{"English self report", "I struggle with fractions. Please remember.", "I struggle with fractions", true},
		{"correcting assistant", "你刚才说地图上1厘米代表100米，比例尺写成1:100。请重新核对。", "比例尺写成1:100", false},
		{"ordinary question", "376厘米是多少米？", "376厘米是多少米", false},
		{"other learner", "同学不会面积单位换算，怎么讲解？", "同学不会面积单位换算", false},
		{"quoted self report", "老师举例说“我不会面积单位换算”，请分析这段话。", "我不会面积单位换算", false},
		{"missing source", "我不会分数", "我不会面积单位换算", false},
		{"criticizing assistant", "我觉得你刚才的解释不对。", "我觉得你刚才的解释不对", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := learnerMemoryEvidence(tc.question, tc.evidence); got != tc.want {
				t.Fatalf("memory attribution = %v, want %v", got, tc.want)
			}
		})
	}
}
