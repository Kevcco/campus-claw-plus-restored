package teachingskills

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"reflect"
	"strings"
)

type VisualEvidence struct {
	FileID      string `json:"file_id"`
	Page        int    `json:"page"`
	Quote       string `json:"quote"`
	CriterionID string `json:"criterion_id"`
}
type VisualPageRef struct {
	FileID   string                  `json:"file_id"`
	Page     int                     `json:"page"`
	SHA256   string                  `json:"sha256"`
	Geometry *assistant.PageGeometry `json:"geometry,omitempty"`
}
type VisualReport struct {
	Model         string           `json:"model"`
	Mode          string           `json:"mode"`
	Status        string           `json:"status"`
	Reason        string           `json:"reason"`
	Transcription string           `json:"transcription"`
	Pages         []VisualPageRef  `json:"pages"`
	Evidence      []VisualEvidence `json:"evidence"`
	Usage         *assistant.Usage `json:"usage"`
}

func (s Service) GradeVisualTask(ctx context.Context, classID, attempt string, snapshot GradingSnapshot, pages []assistant.VisionPage) (*GradeResult, VisualReport, error) {
	report := VisualReport{Model: "qwen3-vl-plus", Mode: "vision", Status: "manual_review", Pages: []VisualPageRef{}, Evidence: []VisualEvidence{}}
	if !attemptPattern.MatchString(attempt) || !materials.ValidID(classID) || !snapshot.Resource.Exists || snapshot.Resource.ClassID != classID || !materials.ValidID(snapshot.Resource.OwnerUserID) || len(pages) < 1 || len(pages) > 12 {
		return nil, report, identity.ErrConflict
	}
	allowed := map[string]bool{}
	for _, page := range pages {
		key := fmt.Sprintf("%s/%d", page.FileID, page.Page)
		if allowed[key] {
			return nil, report, identity.ErrInvalid
		}
		allowed[key] = true
		report.Pages = append(report.Pages, VisualPageRef{FileID: page.FileID, Page: page.Page, SHA256: page.SHA256, Geometry: page.Geometry})
	}
	text, usage, err := s.generate(ctx, assistant.Input{Attempt: attempt, Purpose: Grading, Question: gradeQuestion, Sources: []string{gradingSource(snapshot.Question, snapshot.Answer, snapshot.Criteria)}, Pages: pages})
	if named, ok := s.Generator.(interface {
		ModelName(context.Context, string, string) string
	}); ok {
		report.Model = named.ModelName(ctx, attempt, report.Model)
	}
	report.Usage = usage
	if err != nil {
		report.Reason = "视觉服务未完成本次批改，请教师查看原件。"
		return nil, report, err
	}
	var wire struct {
		Readable      *bool            `json:"readable"`
		Reason        string           `json:"reason"`
		Transcription string           `json:"transcription"`
		Evidence      []VisualEvidence `json:"evidence"`
		Items         []GradeItem      `json:"items"`
		TotalScore    *int             `json:"total_score"`
		MaxTotal      *int             `json:"max_total"`
	}
	if DecodeVisualJSON([]byte(text), &wire) != nil || wire.Readable == nil || len(wire.Transcription) > 24000 || len(wire.Reason) > 4000 {
		return nil, report, ErrInvalidOutput
	}
	report.Transcription = wire.Transcription
	report.Reason = wire.Reason
	if !*wire.Readable {
		if len(wire.Items) != 0 || wire.TotalScore != nil || wire.MaxTotal != nil || len(wire.Evidence) != 0 || !validText(wire.Reason, 2000) {
			return nil, report, ErrInvalidOutput
		}
		return nil, report, nil
	}
	if wire.TotalScore == nil || wire.MaxTotal == nil || len(wire.Evidence) > 32 {
		return nil, report, ErrInvalidOutput
	}
	grade := GradeResult{SchemaVersion: "1", SubmissionID: snapshot.SubmissionID, SubmissionVersion: snapshot.SubmissionVersion, RubricVersion: snapshot.RubricVersion, SkillID: Grading, SkillVersion: Version, Items: wire.Items, TotalScore: *wire.TotalScore, MaxTotal: *wire.MaxTotal}
	if !ValidGradeResult(grade, snapshot.GradeVersion, snapshot.Criteria) {
		return nil, report, ErrInvalidOutput
	}
	criteria := map[string]bool{}
	covered := map[string]bool{}
	for _, item := range snapshot.Criteria {
		criteria[item.ID] = true
	}
	for _, evidence := range wire.Evidence {
		if !allowed[fmt.Sprintf("%s/%d", evidence.FileID, evidence.Page)] || !criteria[evidence.CriterionID] || !validText(evidence.Quote, 1000) || linkPattern.MatchString(evidence.Quote) {
			return nil, report, ErrInvalidOutput
		}
		covered[evidence.CriterionID] = true
	}
	if len(covered) != len(criteria) {
		report.Reason = "部分评分项缺少原卷引用，请查看原件后人工批阅。"
		report.Evidence = wire.Evidence
		return nil, report, nil
	}
	for _, marker := range []string{"[无法辨认]", "【无法辨认】", "[不清楚]", "[模糊]", "[unclear]", "[illegible]"} {
		if strings.Contains(strings.ToLower(wire.Transcription), marker) {
			report.Reason = "转录中仍有无法辨认的内容，请核对原件后人工批阅，不能用猜测的符号评分。"
			report.Evidence = wire.Evidence
			return nil, report, nil
		}
	}
	// Whitespace may differ after transcription; mathematical symbols must not.
	// This is an internal consistency check, not proof that the image was read correctly.
	transcription := strings.Join(strings.Fields(wire.Transcription), "")
	for _, evidence := range wire.Evidence {
		quote := strings.Join(strings.Fields(evidence.Quote), "")
		if quote == "" || !strings.Contains(transcription, quote) {
			report.Reason = "评分引用与转录文字不一致，请核对原卷中的公式、符号和单位后人工批阅。"
			report.Evidence = wire.Evidence
			return nil, report, nil
		}
	}
	report.Status = "suggestion"
	report.Evidence = wire.Evidence
	return &grade, report, nil
}

type VisualReceipt struct {
	Kind   string       `json:"kind"`
	Grade  *GradeResult `json:"grade"`
	Report VisualReport `json:"report"`
}

func EncodeVisualReceipt(grade *GradeResult, report VisualReport) ([]byte, error) {
	return json.Marshal(VisualReceipt{Kind: "visual_grading", Grade: grade, Report: report})
}

// The visual contract explicitly permits absent scores for unreadable work and
// absent usage after interruption. Keep the shared non-null decoder unchanged.
func DecodeVisualJSON(raw []byte, target any) error {
	var checked json.RawMessage
	if strictjson.Decode(raw, &checked) != nil {
		return ErrInvalidOutput
	}
	var value map[string]json.RawMessage
	if json.Unmarshal(checked, &value) != nil || value == nil {
		return ErrInvalidOutput
	}
	typ := reflect.TypeOf(target).Elem()
	fieldsAllowed := map[string]bool{}
	for i := 0; i < typ.NumField(); i++ {
		fieldsAllowed[strings.Split(typ.Field(i).Tag.Get("json"), ",")[0]] = true
	}
	for _, name := range []string{"total_score", "max_total", "grade", "usage"} {
		if fieldsAllowed[name] && string(value[name]) == "null" {
			delete(value, name)
		}
	}
	if report, ok := value["report"]; ok {
		var fields map[string]json.RawMessage
		if json.Unmarshal(report, &fields) != nil {
			return ErrInvalidOutput
		}
		if string(fields["usage"]) == "null" {
			delete(fields, "usage")
		}
		value["report"], _ = json.Marshal(fields)
	}
	normalized, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return strictjson.Decode(normalized, target)
}
