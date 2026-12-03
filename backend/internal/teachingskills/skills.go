// Package teachingskills adapts generation to the three teaching skills.
// Callers authenticate the principal and load business snapshots on the server.
package teachingskills

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

const (
	GuidedSolving    = "guided-solving"
	Grading          = "grading"
	ErrorExplanation = "error-explanation"
	Version          = "1"
)

var (
	ErrInvalidOutput = errors.New("invalid teaching skill output")
	attemptPattern   = regexp.MustCompile("^[a-f0-9]{32}$")
	linkPattern      = regexp.MustCompile(`(?i)https?://|www\.|\]\s*\(`)
)

type Sources interface {
	assistant.Searcher
	GetMaterial(context.Context, identity.Principal, string) (materials.Document, error)
}

type Service struct {
	Generator assistant.Generator
	Sources   Sources
}

// Feedback is the server's published snapshot. The course and owner correspond
// to the same saved feedback row as the question, answer, and comment.
type Feedback struct {
	Resource                  identity.Resource
	Published                 bool
	Question, Answer, Comment string
}

type Reply struct {
	Kind      string               `json:"kind"`
	Text      string               `json:"text"`
	Citations []materials.Citation `json:"citations"`
	Usage     *assistant.Usage     `json:"usage"`
}

func (s Service) Guide(ctx context.Context, p identity.Principal, attempt, question string) (Reply, error) {
 ctx=identity.WithModelPrincipal(ctx,p)
	if err := validateRequest(p, attempt, question); err != nil {
		return Reply{}, err
	}
	if s.Sources == nil {
		return Reply{}, identity.ErrUnavailable
	}
	found, err := s.Sources.SearchMaterials(ctx, p, strings.TrimSpace(question), 10)
	if err != nil {
		return Reply{}, err
	}
	citations := make([]materials.Citation, 0, 10)
	quotes := make([]string, 0, 10)
	remaining := assistant.ContextLimit
	for _, citation := range found.Items {
		length := utf8.RuneCountInString(citation.Quote)
		if length == 0 || length > remaining || len(quotes) == 10 {
			continue
		}
		doc, err := s.Sources.GetMaterial(ctx, p, citation.MaterialID)
		if err != nil {
			return Reply{}, err
		}
		if !materials.CheckCitation(citation, doc) {
			return Reply{}, identity.ErrUnavailable
		}
		quotes = append(quotes, citation.Quote)
		citations = append(citations, citation)
		remaining -= length
	}
	return s.reply(ctx, assistant.Input{Attempt: attempt, Purpose: GuidedSolving, Question: question, Sources: quotes}, citations)
}

func (s Service) Explain(ctx context.Context, p identity.Principal, attempt, question string, f Feedback) (Reply, error) {
 ctx=identity.WithModelPrincipal(ctx,p)
	if err := validateRequest(p, attempt, question); err != nil {
		return Reply{}, err
	}
	if p.Role != "student" {
		return Reply{}, identity.ErrForbidden
	}
	if err := identity.Authorize(p, identity.ReadPersonal, f.Resource); err != nil {
		return Reply{}, err
	}
	if !f.Published {
		return Reply{}, identity.ErrNotFound
	}
	if !validText(f.Question, assistant.ContextLimit) || !validText(f.Answer, assistant.ContextLimit) ||
		!validText(f.Comment, assistant.ContextLimit) {
		return Reply{}, identity.ErrConflict
	}
	snapshot := struct {
		Question string `json:"question"`
		Answer   string `json:"original_answer"`
		Comment  string `json:"published_feedback"`
	}{f.Question, f.Answer, f.Comment}
	return s.reply(ctx, assistant.Input{Attempt: attempt, Purpose: ErrorExplanation, Question: question,
		Sources: []string{encodeSnapshot(snapshot)}}, nil)
}

func (s Service) reply(ctx context.Context, input assistant.Input, citations []materials.Citation) (Reply, error) {
	data, usage, err := s.generate(ctx, input)
	if err != nil {
		return Reply{}, err
	}
	var wire struct {
		Kind      string `json:"kind"`
		Text      string `json:"text"`
		Citations []int  `json:"citations"`
	}
	if strictjson.Decode([]byte(data), &wire) != nil || !validText(wire.Text, 2000) ||
		linkPattern.MatchString(wire.Text) || wire.Citations == nil ||
		(wire.Kind != "clarification" && wire.Kind != "refusal" &&
			!(input.Purpose == GuidedSolving && wire.Kind == "hint") &&
			!(input.Purpose == ErrorExplanation && wire.Kind == "explanation")) {
		return Reply{}, ErrInvalidOutput
	}
	if wire.Kind == "refusal" {
		message := "我可以帮你理解错误并梳理订正步骤。请先写出你打算改动的第一步。"
		if input.Purpose == GuidedSolving {
			message = guidedRefusal(input.Question)
		}
		return Reply{Kind: wire.Kind, Text: message, Citations: []materials.Citation{}, Usage: usage}, nil
	}
	reply := Reply{Kind: wire.Kind, Text: wire.Text, Citations: make([]materials.Citation, 0, len(wire.Citations)), Usage: usage}
	used := make(map[int]bool, len(wire.Citations))
	for _, index := range wire.Citations {
		if index < 1 || index > len(citations) || used[index] {
			return Reply{}, ErrInvalidOutput
		}
		used[index] = true
		reply.Citations = append(reply.Citations, citations[index-1])
	}
	return reply, nil
}

func guidedRefusal(question string) string {
	// Only select server-owned prompts. Neither the question, citations nor
	// generated text are copied into a refusal.
	const intro = "我可以陪你一步步解题。"
	switch {
	case strings.Contains(question, "周长") && !strings.Contains(question, "面积"):
		return intro + "第一步，画出图形并标注已知长度，再写出对应的周长公式。把你写的公式发给我。"
	case strings.Contains(question, "面积") && !strings.Contains(question, "周长"):
		return intro + "第一步，先辨认图形，标注已知尺寸和单位，再写出对应的面积公式。把你写的公式发给我。"
	case strings.Contains(question, "比例") || strings.Contains(question, "配比"):
		return intro + "第一步，列出要比较的两个量和各自单位，明确哪两个量对应，再试着写出比例关系。"
	default:
		return intro + "先列出已知条件和目标，尝试第一步，再把你的思路发给我。"
	}
}

func validateRequest(p identity.Principal, attempt, question string) error {
	if err := materials.Readable(p); err != nil {
		return err
	}
	if !materials.ValidID(p.UserID) || !materials.ValidID(p.ClassID) ||
		!attemptPattern.MatchString(p.SessionID) || p.SessionVersion < 1 {
		return identity.ErrUnauthenticated
	}
	if !attemptPattern.MatchString(attempt) || !validText(question, 2000) {
		return identity.ErrInvalid
	}
	return nil
}

func validText(value string, limit int) bool {
	return utf8.ValidString(value) && strings.TrimSpace(value) != "" && utf8.RuneCountInString(value) <= limit
}

// All callers supply concrete snapshots composed of strings and integers.
func encodeSnapshot(snapshot any) string {
	raw, _ := json.Marshal(snapshot)
	return string(raw)
}

func (s Service) generate(parent context.Context, input assistant.Input) (string, *assistant.Usage, error) {
	if s.Generator == nil {
		return "", nil, identity.ErrUnavailable
	}
	remaining := assistant.ContextLimit
	for _, source := range input.Sources {
		n := utf8.RuneCountInString(source)
		if n == 0 || n > remaining {
			return "", nil, identity.ErrInvalid
		}
		remaining -= n
	}
	ctx, stop := context.WithTimeout(parent, assistant.GenerationLimit)
	defer stop()
	if err := ctx.Err(); err != nil {
		return "", nil, err
	}
	stream, err := s.Generator.Open(ctx, input)
	if err != nil {
		return "", nil, err
	}
	defer stream.Close()
	var body strings.Builder
	size := 0
	for {
		frame, err := stream.Next(ctx)
		if err != nil {
			return "", nil, err
		}
		if err := ctx.Err(); err != nil {
			return "", nil, err
		}
		switch frame.Kind {
		case "token":
			size += utf8.RuneCountInString(frame.Text)
			if size > assistant.OutputLimit || frame.Text == "" || !utf8.ValidString(frame.Text) {
				return "", nil, ErrInvalidOutput
			}
			body.WriteString(frame.Text)
		case "done":
			if body.Len() == 0 {
				return "", nil, ErrInvalidOutput
			}
			return body.String(), frame.Usage, nil
		default:
			return "", nil, ErrInvalidOutput
		}
	}
}
