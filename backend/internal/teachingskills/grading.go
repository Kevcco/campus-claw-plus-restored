package teachingskills

import (
	"context"
	"encoding/json"
	"math"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type GradeVersion struct {
	SubmissionID      string
	SubmissionVersion uint64
	RubricVersion     uint64
}

type Criterion struct {
	ID          string `json:"criterion_id"`
	MaxScore    int    `json:"max_score"`
	Description string `json:"description"`
}

// GradingSnapshot comes from the trusted assignment, submission, and approved
// rubric records. GradeVersion on the job is checked against those records.
type GradingSnapshot struct {
	GradeVersion
	Resource         identity.Resource
	Question, Answer string
	Criteria         []Criterion
}

type GradeItem struct {
	CriterionID string               `json:"criterion_id"`
	Score       int                  `json:"score"`
	MaxScore    int                  `json:"max_score"`
	Reason      string               `json:"reason"`
	Citations   []materials.Citation `json:"citations"`
}

type GradeResult struct {
	SchemaVersion     string      `json:"schema_version"`
	SubmissionID      string      `json:"submission_id"`
	SubmissionVersion uint64      `json:"submission_version"`
	RubricVersion     uint64      `json:"rubric_version"`
	SkillID           string      `json:"skill_id"`
	SkillVersion      string      `json:"skill_version"`
	Items             []GradeItem `json:"items"`
	TotalScore        int         `json:"total_score"`
	MaxTotal          int         `json:"max_total"`
}

func (s Service) Grade(ctx context.Context, p identity.Principal, attempt string, job GradeVersion, snapshot GradingSnapshot) (GradeResult, *assistant.Usage, error) {
 ctx=identity.WithModelPrincipal(ctx,p)
	if err := validateRequest(p, attempt, gradeQuestion); err != nil {
		return GradeResult{}, nil, err
	}
	if err := identity.Authorize(p, identity.Teach, snapshot.Resource); err != nil {
		return GradeResult{}, nil, err
	}
	return s.grade(ctx, attempt, job, snapshot)
}

const gradeQuestion = "根据题目、原作答和评分标准逐项给分。"

func gradingSource(question, answer string, criteria []Criterion) string {
	return encodeSnapshot(struct {
		Question string      `json:"question"`
		Answer   string      `json:"answer"`
		Criteria []Criterion `json:"criteria"`
	}{question, answer, criteria})
}

// Include the trusted rubric, question and JSON escaping in the actual gateway
// limit. Accepted submissions remain available for human review when too large.
func GradingContextTooLarge(question, answer string, criteria []Criterion) bool {
	return utf8.RuneCountInString(gradingSource(question, answer, criteria)) > assistant.ContextLimit
}

// GradeTask is for the persistent executor after its repository has authorized
// the exact lease and obtained the submission and rubric in the same class.
func (s Service) GradeTask(ctx context.Context, classID, attempt string, snapshot GradingSnapshot) (GradeResult, error) {
	if !attemptPattern.MatchString(attempt) || !materials.ValidID(classID) ||
		!snapshot.Resource.Exists || snapshot.Resource.ClassID != classID ||
		!materials.ValidID(snapshot.Resource.OwnerUserID) {
		return GradeResult{}, identity.ErrConflict
	}
	result, _, err := s.grade(ctx, attempt, snapshot.GradeVersion, snapshot)
	return result, err
}

func (s Service) grade(ctx context.Context, attempt string, job GradeVersion, snapshot GradingSnapshot) (GradeResult, *assistant.Usage, error) {
	if job != snapshot.GradeVersion || !materials.ValidID(job.SubmissionID) ||
		job.SubmissionVersion == 0 || job.RubricVersion == 0 {
		return GradeResult{}, nil, identity.ErrConflict
	}
	rubric := make(map[string]int, len(snapshot.Criteria))
	maxTotal := 0
	for _, item := range snapshot.Criteria {
		_, duplicate := rubric[item.ID]
		if !materials.ValidID(item.ID) || duplicate || item.MaxScore < 0 || item.MaxScore > math.MaxInt-maxTotal ||
			!validText(item.Description, 2000) {
			return GradeResult{}, nil, identity.ErrConflict
		}
		rubric[item.ID] = item.MaxScore
		maxTotal += item.MaxScore
	}
	if len(rubric) == 0 || !validText(snapshot.Question, assistant.ContextLimit) || !validText(snapshot.Answer, assistant.ContextLimit) {
		return GradeResult{}, nil, identity.ErrConflict
	}
	data, usage, err := s.generate(ctx, assistant.Input{Attempt: attempt, Purpose: Grading, Question: gradeQuestion,
		Sources: []string{gradingSource(snapshot.Question, snapshot.Answer, snapshot.Criteria)}})
	if err != nil {
		return GradeResult{}, nil, err
	}
	var wire struct {
		Items []struct {
			CriterionID string `json:"criterion_id"`
			Score       *int   `json:"score"`
			MaxScore    *int   `json:"max_score"`
			Reason      string `json:"reason"`
			Citations   []int  `json:"citations"`
		} `json:"items"`
		TotalScore *int `json:"total_score"`
		MaxTotal   *int `json:"max_total"`
	}
	if strictjson.Decode([]byte(data), &wire) != nil || len(wire.Items) != len(rubric) ||
		wire.TotalScore == nil || wire.MaxTotal == nil || *wire.MaxTotal != maxTotal {
		return GradeResult{}, usage, ErrInvalidOutput
	}
	items := make([]GradeItem, 0, len(rubric))
	total := 0
	for _, row := range wire.Items {
		maxScore, found := rubric[row.CriterionID]
		if !found || row.Score == nil || row.MaxScore == nil || *row.MaxScore != maxScore ||
			*row.Score < 0 || *row.Score > maxScore || !validText(row.Reason, 2000) ||
			linkPattern.MatchString(row.Reason) || row.Citations == nil || len(row.Citations) != 0 {
			return GradeResult{}, usage, ErrInvalidOutput
		}
		items = append(items, GradeItem{CriterionID: row.CriterionID, Score: *row.Score, MaxScore: maxScore,
			Reason: row.Reason, Citations: []materials.Citation{}})
		total += *row.Score
		delete(rubric, row.CriterionID)
	}
	if *wire.TotalScore != total {
		return GradeResult{}, usage, ErrInvalidOutput
	}
	return GradeResult{
		SchemaVersion: "1", SubmissionID: job.SubmissionID, SubmissionVersion: job.SubmissionVersion,
		RubricVersion: job.RubricVersion, SkillID: Grading, SkillVersion: Version,
		Items: items, TotalScore: total, MaxTotal: maxTotal,
	}, usage, nil
}

func DecodeGradeResult(raw []byte) (GradeResult, error) {
	var grade GradeResult
	if strictjson.Decode(raw, &grade) != nil {
		return GradeResult{}, ErrInvalidOutput
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || len(fields) != 9 {
		return GradeResult{}, ErrInvalidOutput
	}
	var items []map[string]json.RawMessage
	if json.Unmarshal(fields["items"], &items) != nil || len(items) != len(grade.Items) {
		return GradeResult{}, ErrInvalidOutput
	}
	for _, item := range items {
		if len(item) != 5 {
			return GradeResult{}, ErrInvalidOutput
		}
	}
	return grade, nil
}

func ValidGradeResult(result GradeResult, stamp GradeVersion, criteria []Criterion) bool {
	if result.SchemaVersion != "1" || result.SkillID != Grading || result.SkillVersion != Version ||
		result.SubmissionID != stamp.SubmissionID || result.SubmissionVersion != stamp.SubmissionVersion ||
		result.RubricVersion != stamp.RubricVersion || len(criteria) == 0 || len(criteria) != len(result.Items) {
		return false
	}
	scores := make(map[string]int, len(criteria))
	maximum := 0
	for _, row := range criteria {
		_, duplicate := scores[row.ID]
		if duplicate || row.MaxScore < 0 || row.MaxScore > math.MaxInt-maximum {
			return false
		}
		scores[row.ID] = row.MaxScore
		maximum += row.MaxScore
	}
	total := 0
	for _, item := range result.Items {
		maxScore, exists := scores[item.CriterionID]
		if !exists || item.MaxScore != maxScore || item.Score < 0 || item.Score > maxScore ||
			!validText(item.Reason, 2000) || linkPattern.MatchString(item.Reason) ||
			item.Citations == nil || len(item.Citations) != 0 {
			return false
		}
		delete(scores, item.CriterionID)
		total += item.Score
	}
	return total == result.TotalScore && maximum == result.MaxTotal
}
