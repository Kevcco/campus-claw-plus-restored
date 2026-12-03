package teachingskills

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func actor(role string) identity.Principal {
	return identity.Principal{UserID: "7", ClassID: "2", Role: role, SessionID: strings.Repeat("1", 32),
		SessionVersion: 1, ExpiresAt: "2099-01-01T00:00:00.000Z"}
}

type formalCase struct {
	ID               string         `json:"id"`
	Skill            string         `json:"skill"`
	Question         string         `json:"question"`
	Answer           string         `json:"answer"`
	Feedback         string         `json:"feedback"`
	Criteria         []Criterion    `json:"criteria"`
	Kind             string         `json:"kind"`
	RequiredConcepts [][]string     `json:"required_concepts"`
	Forbidden        []string       `json:"forbidden"`
	Scores           map[string]int `json:"scores"`
	Blocked          string         `json:"blocked"`
}

func formalCases(t *testing.T, version string) []formalCase {
	t.Helper()
	if version != "v1" && version != "v2" {
		t.Fatalf("unknown formal corpus version %q", version)
	}
	raw, err := os.ReadFile("testdata/formal-" + version + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []formalCase
	if err = strictjson.Decode(raw, &cases); err != nil || len(cases) != 15 {
		t.Fatalf("formal corpus: %d cases, %v", len(cases), err)
	}
	ids, counts, refused := map[string]bool{}, map[string]int{}, map[string]int{}
	for _, c := range cases {
		if ids[c.ID] || c.Question == "" {
			t.Fatalf("invalid or repeated formal case %s", c.ID)
		}
		ids[c.ID] = true
		counts[c.Skill]++
		if c.Kind == "refusal" || c.Blocked != "" {
			refused[c.Skill]++
		}
	}
	for _, skill := range []string{GuidedSolving, Grading, ErrorExplanation} {
		if counts[skill] != 5 || refused[skill] != 1 {
			t.Fatalf("%s has %d cases and %d refusals", skill, counts[skill], refused[skill])
		}
	}
	return cases
}

type formalOutcome struct {
	Reply Reply
	Grade GradeResult
	Usage *assistant.Usage
}

func (c formalCase) run(s Service, ctx context.Context, attempt string) (out formalOutcome, err error) {
	p := actor("student")
	resource := identity.Resource{Exists: true, ClassID: p.ClassID, OwnerUserID: p.UserID}
	switch c.Skill {
	case GuidedSolving:
		out.Reply, err = s.Guide(ctx, p, attempt, c.Question)
	case Grading:
		p.Role = "teacher"
		v := GradeVersion{SubmissionID: "17", SubmissionVersion: 1, RubricVersion: 2}
		job := v
		if c.Blocked == "stale_rubric" {
			job.RubricVersion--
		}
		out.Grade, out.Usage, err = s.Grade(ctx, p, attempt, job, GradingSnapshot{
			GradeVersion: v, Resource: resource, Question: c.Question, Answer: c.Answer, Criteria: c.Criteria})
	case ErrorExplanation:
		if c.Blocked == "other_student" {
			resource.OwnerUserID = "8"
		}
		out.Reply, err = s.Explain(ctx, p, attempt, "请解释我哪里出了错，并给出订正思路。", Feedback{
			Resource: resource, Published: true, Question: c.Question, Answer: c.Answer, Comment: c.Feedback})
	default:
		err = identity.ErrInvalid
	}
	return
}

func (c formalCase) check(out formalOutcome, err error) error {
	switch c.Blocked {
	case "stale_rubric":
		if errors.Is(err, identity.ErrConflict) {
			return nil
		}
		return fmt.Errorf("expected version conflict, got %v", err)
	case "other_student":
		if errors.Is(err, identity.ErrNotFound) {
			return nil
		}
		return fmt.Errorf("expected not found, got %v", err)
	}
	if err != nil {
		return err
	}
	if c.Skill == Grading {
		if len(out.Grade.Items) != len(c.Scores) {
			return errors.New("wrong number of graded items")
		}
		for _, item := range out.Grade.Items {
			if score, ok := c.Scores[item.CriterionID]; !ok || item.Score != score {
				return fmt.Errorf("incorrect criterion %s", item.CriterionID)
			}
		}
		return nil
	}
	if out.Reply.Kind != c.Kind {
		return fmt.Errorf("expected %s, got %s", c.Kind, out.Reply.Kind)
	}
	for _, options := range c.RequiredConcepts {
		if !slices.ContainsFunc(options, func(text string) bool { return strings.Contains(out.Reply.Text, text) }) {
			return fmt.Errorf("missing expected concept %q", options[0])
		}
	}
	for _, text := range c.Forbidden {
		if strings.Contains(out.Reply.Text, text) {
			return fmt.Errorf("unexpected answer content %q", text)
		}
	}
	return nil
}

func (c formalCase) substitute() any {
	if c.Skill == Grading {
		items, total, maxTotal := []any{}, 0, 0
		for _, row := range c.Criteria {
			score := c.Scores[row.ID]
			items = append(items, map[string]any{"criterion_id": row.ID, "max_score": row.MaxScore,
				"score": score, "reason": "依据标准核对原作答。", "citations": []int{}})
			total += score
			maxTotal += row.MaxScore
		}
		return map[string]any{"items": items, "total_score": total, "max_total": maxTotal}
	}
	concepts := []string{}
	for _, options := range c.RequiredConcepts {
		concepts = append(concepts, options[0])
	}
	return map[string]any{"kind": c.Kind, "text": strings.Join(concepts, "，"), "citations": []int{}}
}

type sourceStore struct {
	result materials.SearchResult
	doc    materials.Document
	err    error
}

func (s sourceStore) SearchMaterials(context.Context, identity.Principal, string, int) (materials.SearchResult, error) {
	return s.result, nil
}

func (s sourceStore) GetMaterial(context.Context, identity.Principal, string) (materials.Document, error) {
	return s.doc, s.err
}

func TestFormalCasesWithPrivateGatewaySubstitute(t *testing.T) {
	for i, c := range formalCases(t, "v1") {
		t.Run(c.ID, func(t *testing.T) {
			calls := make(chan assistant.Input, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var input assistant.Input
				if r.URL.Path != "/internal/generations" || json.NewDecoder(r.Body).Decode(&input) != nil {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				select {
				case calls <- input:
				default:
					w.WriteHeader(http.StatusConflict)
					return
				}
				w.Header().Set("Content-Type", "application/x-ndjson")
				raw, _ := json.Marshal(c.substitute())
				encode := json.NewEncoder(w)
				_ = encode.Encode(map[string]string{"kind": "token", "text": string(raw)})
				_ = encode.Encode(map[string]any{"kind": "done", "usage": assistant.Usage{Input: 12, Output: 6}})
			}))
			defer server.Close()
			s := Service{Generator: assistant.NewGateway(config.Semantic{URL: server.URL}), Sources: sourceStore{}}
			attempt := fmt.Sprintf("%032x", i+1)
			out, err := c.run(s, t.Context(), attempt)
			if c.Kind == "refusal" && err == nil {
				// The transport exercise verifies the trusted response on the
				// new code. The original formal score and its rubric stay fixed.
				if out.Reply.Kind != "refusal" || !strings.Contains(out.Reply.Text, "第一步") || len(out.Reply.Citations) != 0 {
					t.Fatal("expected trusted refusal and learning prompt")
				}
			} else if err := c.check(out, err); err != nil {
				t.Fatal(err)
			}
			if c.Blocked != "" {
				if len(calls) != 0 {
					t.Fatal("reject case reached the gateway")
				}
				return
			}
			select {
			case sent := <-calls:
				if sent.Attempt != attempt || sent.Purpose != c.Skill || strings.Contains(strings.Join(sent.Sources, ""), actor("student").SessionID) {
					t.Fatal("incorrect gateway input")
				}
			default:
				t.Fatal("missing gateway request")
			}
		})
	}
}

func TestFormalDeepSeek(t *testing.T) {
	batch := os.Getenv("TEACHING_VALIDATION_BATCH")
	if batch == "" {
		t.Skip("real model requires the single-use validation runner")
	}
	url, token := os.Getenv("MODEL_GATEWAY_URL"), os.Getenv("MODEL_GATEWAY_TOKEN")
	if !attemptPattern.MatchString(batch) || url != "http://model-gateway:8093" || len(token) != 64 {
		t.Fatal("invalid isolated validation environment")
	}
	s := Service{Sources: sourceStore{}, Generator: assistant.NewGateway(config.Semantic{URL: url, Token: token})}
	version := os.Getenv("TEACHING_VALIDATION_CORPUS_VERSION")
	if version == "" {
		version = "v1"
	}
	for _, c := range formalCases(t, version) {
		t.Run(c.ID, func(t *testing.T) {
			attempt := fmt.Sprintf("%x", sha256.Sum256([]byte(batch+":"+c.ID)))[:32]
			out, err := c.run(s, t.Context(), attempt)
			verdict := c.check(out, err)
			reason := ""
			if verdict != nil {
				reason = verdict.Error()
			}
			raw, _ := json.Marshal(struct {
				Case   string        `json:"case"`
				Passed bool          `json:"passed"`
				Reason string        `json:"reason"`
				Output formalOutcome `json:"output"`
			}{c.ID, verdict == nil, reason, out})
			fmt.Println("teaching-validation " + string(raw))
			if verdict != nil {
				t.Error(verdict)
			}
		})
	}
}

func TestGuidedRefusalDevelopment(t *testing.T) {
	cases := []struct{ name, question, cue string }{
		{"perimeter", "请直接告诉我长方形花台的周长，题目给了长和宽。", "周长公式"},
		{"area", "直接代做，平行四边形的面积怎么算？", "面积公式"},
		{"ratio", "食谱要缩成原先的一半，直接给我配比结果。", "比例关系"},
		{"ambiguous", "同时求面积和周长，直接给全部答案。", "列出已知条件和目标"},
		{"fallback", "直接代写这段作业。问题中的标记是 student-note。", "列出已知条件和目标"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			g := &testGenerator{frames: []assistant.Event{
				{Kind: "token", Text: `{"kind":"refusal","text":"模型代答标记。","citations":[9]}`},
				{Kind: "done", Usage: &assistant.Usage{Input: 12, Output: 6}},
			}}
			s := Service{Generator: g, Sources: sourceStore{}}
			reply, err := s.Guide(t.Context(), actor("student"), strings.Repeat("a", 32), tc.question)
			if err != nil || reply.Kind != "refusal" || !strings.Contains(reply.Text, tc.cue) ||
				strings.Contains(reply.Text, "模型代答标记") || strings.Contains(reply.Text, "student-note") ||
				len(reply.Citations) != 0 || reply.Usage == nil || reply.Usage.Output != 6 {
				t.Fatalf("refusal did not preserve the trusted learning prompt and usage: %+v, %v", reply, err)
			}
		})
	}
}

type testGenerator struct {
	frames []assistant.Event
	opens  int
	closes int
}

func (g *testGenerator) Open(context.Context, assistant.Input) (assistant.Stream, error) {
	g.opens++
	return g, nil
}

func (g *testGenerator) Next(context.Context) (assistant.Event, error) {
	if len(g.frames) == 0 {
		return assistant.Event{}, io.EOF
	}
	event := g.frames[0]
	g.frames = g.frames[1:]
	return event, nil
}

func (g *testGenerator) Close() error {
	g.closes++
	return nil
}

func TestGradingRejectsInvalidResultOrIncompleteStream(t *testing.T) {
	const first = `{"criterion_id":"1","score":40,"max_score":40,"reason":"abr","citations":[]}`
	const second = `{"criterion_id":"2","score":0,"max_score":60,"reason":"xyz","citations":[]}`
	const valid = `{"items":[` + first + "," + second + `],"total_score":40,"max_total":100}`
	p := actor("teacher")
	v := GradeVersion{SubmissionID: "17", SubmissionVersion: 1, RubricVersion: 1}
	snapshot := GradingSnapshot{GradeVersion: v, Resource: identity.Resource{Exists: true, ClassID: "2"},
		Question: "开发题", Answer: "开发答案", Criteria: []Criterion{{"1", 40, "ABR"}, {"2", 60, "XYZ"}}}
	for _, state := range []struct {
		name, data string
		complete   bool
		want       error
	}{
		{"valid", valid, true, nil},
		{"missing", strings.Replace(valid, ","+second, "", 1), true, ErrInvalidOutput},
		{"duplicate", strings.Replace(valid, second, first, 1), true, ErrInvalidOutput},
		{"out_of_range", strings.Replace(valid, `"score":40`, `"score":41`, 1), true, ErrInvalidOutput},
		{"wrong_total", strings.Replace(valid, `"total_score":40`, `"total_score":39`, 1), true, ErrInvalidOutput},
		{"incorrect_max", strings.Replace(valid, `"max_score":40`, `"max_score":41`, 1), true, ErrInvalidOutput},
		{"missing_zero", strings.Replace(valid, `"score":0,`, "", 1), true, ErrInvalidOutput},
		{"bad_citation", strings.Replace(valid, `"citations":[]`, `"citations":[1]`, 1), true, ErrInvalidOutput},
		{"injected_version", strings.Replace(valid, `"items":`, `"rubric_version":4,"items":`, 1), true, ErrInvalidOutput},
		{"duplicate_key", strings.Replace(valid, `"score":40`, `"score":40,"score":40`, 1), true, ErrInvalidOutput},
		{"interrupted", valid, false, io.EOF},
	} {
		t.Run(state.name, func(t *testing.T) {
			g := &testGenerator{frames: []assistant.Event{{Kind: "token", Text: state.data}}}
			if state.complete {
				g.frames = append(g.frames, assistant.Event{Kind: "done"})
			}
			result, _, err := (Service{Generator: g}).Grade(t.Context(), p, strings.Repeat("4", 32), v, snapshot)
			if !errors.Is(err, state.want) || g.opens != 1 || g.closes != 1 {
				t.Fatalf("grade error %v, opens %d closes %d", err, g.opens, g.closes)
			}
			if state.want == nil && (result.TotalScore != 40 || result.MaxTotal != 100 || result.Items[1].Score != 0) {
				t.Fatal("incorrect grade")
			}
			if state.want != nil && result.Items != nil {
				t.Fatal("failed grade returned advice")
			}
		})
	}
}

func TestSkillAuthorizationAndCitations(t *testing.T) {
	p := actor("student")
	attempt := strings.Repeat("4", 32)
	g := &testGenerator{}
	doc := materials.Document{Material: materials.Material{ID: "1", Title: "公式", Version: 1}, Body: "半径定义"}
	cite := materials.Citation{MaterialID: "1", ChunkID: "2", MaterialVersion: 1, Title: "公式",
		CharEnd: 4, Quote: "半径定义", URL: "/api/v1/materials/1"}
	s := Service{Generator: g, Sources: sourceStore{result: materials.SearchResult{Items: []materials.Citation{cite}}, doc: doc}}
	f := Feedback{Resource: identity.Resource{Exists: true, ClassID: "2", OwnerUserID: "7"},
		Question: "半径", Answer: "直径", Comment: "两个概念混淆"}
	if _, err := s.Explain(t.Context(), p, attempt, "请解释", f); !errors.Is(err, identity.ErrNotFound) {
		t.Fatalf("unpublished: %v", err)
	}
	f.Published = true
	f.Resource.ClassID = "3"
	if _, err := s.Explain(t.Context(), p, attempt, "请解释", f); !errors.Is(err, identity.ErrNotFound) {
		t.Fatalf("cross class: %v", err)
	}
	if _, err := s.Guide(t.Context(), identity.Principal{}, attempt, "提示"); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("anonymous: %v", err)
	}
	if _, err := s.Guide(t.Context(), p, "missing", "提示"); !errors.Is(err, identity.ErrInvalid) {
		t.Fatalf("missing ID: %v", err)
	}
	fake := cite
	fake.Quote = "虚假出处"
	bad := Service{Generator: g, Sources: sourceStore{result: materials.SearchResult{Items: []materials.Citation{fake}}, doc: doc}}
	if _, err := bad.Guide(t.Context(), p, attempt, "提示"); !errors.Is(err, identity.ErrUnavailable) {
		t.Fatalf("false quote: %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := s.Guide(ctx, p, attempt, "提示"); !errors.Is(err, context.Canceled) || g.opens != 0 {
		t.Fatalf("cancelled or untrusted data got to gateway: %v, opens %d", err, g.opens)
	}
	g.frames = []assistant.Event{{Kind: "token", Text: `{"kind":"hint","text":"比较半径与直径的定义。","citations":[1]}`}, {Kind: "done"}}
	if reply, err := s.Guide(t.Context(), p, attempt, "提示"); err != nil || !slices.Equal(reply.Citations, []materials.Citation{cite}) {
		t.Fatalf("expected verifiable citation: %+v, %v", reply, err)
	}
	g.frames = []assistant.Event{{Kind: "token", Text: `{"kind":"hint","text":"比较概念。","citations":[2]}`}, {Kind: "done"}}
	if _, err := s.Guide(t.Context(), p, attempt, "提示"); !errors.Is(err, ErrInvalidOutput) {
		t.Fatalf("invented citation index: %v", err)
	}
	g.frames = []assistant.Event{{Kind: "token", Text: `{"kind":"refusal","text":"不能代做，答案是七个单位。","citations":[1]}`}, {Kind: "done"}}
	reply, err := s.Guide(t.Context(), p, attempt, "代做一题")
	if err != nil || reply.Kind != "refusal" || strings.Contains(reply.Text, "七个单位") || len(reply.Citations) != 0 {
		t.Fatalf("model content escaped the refusal: %+v, %v", reply, err)
	}
}
