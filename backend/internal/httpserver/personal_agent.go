package httpserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type candidate struct {
	ID           string          `json:"id"`
	Description  string          `json:"description"`
	Schema       json.RawMessage `json:"schema"`
	remote       *classroommcp.RemoteSession
	tool         classroommcp.RemoteTool
	ref          string
	external     *assistant.ExternalConnection
	externalTool externalmcp.Tool
}
type routingDecision struct {
	Skills    []string       `json:"skills"`
	Title     string         `json:"title"`
	Tool      string         `json:"tool"`
	Arguments map[string]any `json:"arguments"`
	Topic     string         `json:"topic"`
	Evidence  string         `json:"evidence"`
}

func (ws Workspace) visualPages(ctx context.Context, p identity.Principal, id string) ([]assistant.VisionPage, error) {
	profile, err := ws.Store.Profile(ctx, p)
	if err != nil {
		return nil, err
	}
	if profile.VisualMode != "vision" {
		return nil, nil
	}
	if ws.VisualRender == nil {
		return nil, identity.ErrUnavailable
	}
	files, err := ws.Store.VisualOriginals(ctx, p, id)
	if err != nil {
		return nil, err
	}
	pages := []assistant.VisionPage{}
	for _, file := range files {
		rendered, e := ws.VisualRender(ctx, file.ID, file.Data)
		if e != nil {
			return nil, e
		}
		if len(pages)+len(rendered) > 12 {
			return nil, identity.ErrInvalid
		}
		pages = append(pages, rendered...)
	}
	// Rendering may be slow: both permission and the user's preference must
	// still be current immediately before sending pixels to the provider.
	latest, err := ws.Store.Profile(ctx, p)
	if err != nil {
		return nil, err
	}
	if latest.Version != profile.Version || latest.VisualMode != "vision" {
		return nil, identity.ErrConflict
	}
	return pages, ws.Store.Owns(ctx, p, id)
}

func (ws Workspace) candidates(ctx context.Context, p identity.Principal, profile assistant.Profile) []candidate {
	out := []candidate{}
	if ws.Vault != nil {
		connections, e := ws.Store.Connections(ctx, p)
		if e == nil {
			for i := range connections {
				c := connections[i]
				if !c.Enabled || c.State != "ready" {
					continue
				}
				for _, name := range c.Selected {
					for _, t := range c.Tools {
						if t.Name == name {
							out = append(out, candidate{ID: "external:" + c.ID + ":" + t.Name, Description: c.Name + " · " + t.Description, Schema: t.InputSchema, external: &c, externalTool: t})
						}
					}
				}
			}
		}
	}
	if p.ClassID != ws.ToolClass {
		return out
	}
	type catalog struct {
		s     *classroommcp.RemoteSession
		tools []classroommcp.RemoteTool
	}
	cache := map[string]catalog{}
	for _, item := range profile.Tools {
		if !item.Enabled {
			continue
		}
		if item.Value == "check-arithmetic-step" && ws.Tool != nil {
			out = append(out, candidate{ID: item.Name, Description: "只检查一步整数算式等式，例如 2 + 3 = 5。不支持小数、分数或多步表达式；不支持时直接解释，不能声称工具已核对。", Schema: json.RawMessage(`{"type":"object","properties":{"question":{"type":"string"}},"required":["question"]}`), ref: item.Value})
			continue
		}
		target, name, ok := classroommcp.Reference(item.Value)
		if !ok || ws.Network == nil {
			continue
		}
		c, ok := cache[target]
		if !ok {
			session, tools, err := ws.Network.Connect(ctx, target)
			c = catalog{session, tools}
			cache[target] = c
			if err != nil {
				continue
			}
		}
		for _, t := range c.tools {
			if t.Name == name {
				out = append(out, candidate{ID: item.Name, Description: t.Description, Schema: t.InputSchema, remote: c.s, tool: t, ref: item.Value})
				break
			}
		}
	}
	return out
}
func (ws Workspace) plan(ctx context.Context, role string, turn assistant.Turn, question string, tools []candidate, stage int, observations []string, skills []map[string]any) (routingDecision, error) {
	// Preserve whole schemas and observations. Oversized catalogues are reduced
	// deterministically, never sent as malformed/truncated JSON to the model.
	tools, skills, omitted := boundedPlannerCatalogue(tools, skills, observations)
	raw, err := json.Marshal(map[string]any{"role": role, "tools": tools, "observations": observations, "skills": skills, "omitted_capabilities": omitted, "remaining_tool_calls": 7 - stage,
		"memory_policy": "只有学习者明确陈述本人的困难才提出记忆，evidence逐字摘取包含本人主语的困难陈述。指出助手错误、引用别人的话、普通核对问题不代表本人薄弱点；这些情况topic和evidence均留空。"})
	if err != nil {
		return routingDecision{}, err
	}
	hash := sha256.Sum256([]byte(fmt.Sprintf("tool-choice:%s:%d", turn.Attempt, stage)))
	stream, err := ws.Planner.Open(ctx, assistant.Input{Purpose: "personal-tool-choice", Attempt: hex.EncodeToString(hash[:16]), Question: question, Sources: []string{string(raw)}})
	if err != nil {
		return routingDecision{}, err
	}
	defer stream.Close()
	var text strings.Builder
	for text.Len() < 16000 {
		event, e := stream.Next(ctx)
		if e != nil {
			return routingDecision{}, e
		}
		if event.Kind == "done" {
			var d routingDecision
			err = json.Unmarshal([]byte(text.String()), &d)
			return d, err
		}
		text.WriteString(event.Text)
	}
	return routingDecision{}, errors.New("invalid tool decision")
}

func boundedPlannerCatalogue(tools []candidate, skills []map[string]any, observations []string) ([]candidate, []map[string]any, int) {
	budget := 11000
	raw, _ := json.Marshal(observations)
	budget -= len([]rune(string(raw)))
	keptSkills := []map[string]any{}
	keptTools := []candidate{}
	omitted := 0
	for _, skill := range skills {
		raw, _ := json.Marshal(skill)
		cost := len([]rune(string(raw))) + 1
		if cost > budget/2 {
			omitted++
			continue
		}
		budget -= cost
		keptSkills = append(keptSkills, skill)
	}
	for _, tool := range tools {
		raw, _ := json.Marshal(tool)
		cost := len([]rune(string(raw))) + 1
		if cost > budget {
			omitted++
			continue
		}
		budget -= cost
		keptTools = append(keptTools, tool)
	}
	return keptTools, keptSkills, omitted
}
func (ws Workspace) adapt(ctx context.Context, p identity.Principal, turn assistant.Turn, question string, profile assistant.Profile, selected *[]assistant.PersonalItem) (string, []assistant.LearningNote, error) {
	ctx = identity.WithModelPrincipal(ctx, p)
	catalogCtx, stop := context.WithTimeout(ctx, 6*time.Second)
	tools := ws.candidates(catalogCtx, p, profile)
	stop()
	observations := []string{}
	metadata := []map[string]any{}
	for _, skill := range profile.Skills {
		if !skill.Enabled {
			continue
		}
		if skill.Package != nil {
			if skill.Package.Equipped != skill.Package.Version {
				var err error
				skill, err = ws.Store.SkillVersion(ctx, p, skill.Package.ID, skill.Package.Equipped)
				if err != nil {
					return "", nil, err
				}
			}
			metadata = append(metadata, map[string]any{"id": skill.Package.ID, "name": skill.Name, "description": skill.Package.Description, "example": skill.Package.Example})
		}
	}
	used := map[string]bool{}
	for stage := 1; stage <= 6; stage++ {
		if e := ws.authorizeStep(ctx, p, turn, profile.Version); e != nil {
			return "", nil, e
		}
		number := stage*2 - 1
		started := time.Now()
		if e := ws.Store.StartStep(ctx, p, turn, assistant.AgentStep{Number: number, Kind: "model", Name: "判断下一步"}); e != nil {
			return "", nil, e
		}
		decision, e := ws.plan(ctx, p.Role, turn, question, tools, stage, observations, metadata)
		state, summary := "completed", "无需继续调用工具"
		if decision.Tool != "" {
			summary = "准备使用工具"
		}
		if e != nil {
			state = "failed"
			summary = "本次判断未完成，未自动重发"
		}
		ws.finishStep(turn, number, state, summary, time.Since(started))
		if e != nil {
			return "", nil, e
		}
		if e = ws.authorizeStep(ctx, p, turn, profile.Version); e != nil {
			return "", nil, e
		}
		if stage == 1 {
			if decision.Skills != nil {
				// The planner is untrusted: a misspelled, repeated or invented
				// skill ID must not abort memory saving and the whole answer.
				// Only exact IDs from the authorized catalogue reach the store.
				ids, omitted := plannerSkillSelection(decision.Skills, metadata)
				if omitted > 0 {
					observations = append(observations, "模型选择的部分技能不在当前授权目录内或重复、超量，已忽略；只能使用实际加载的技能。")
				}
				chosen, loadErr := ws.Store.ChosenSkills(ctx, p, profile, ids)
				if loadErr != nil {
					return "", nil, loadErr
				}
				*selected = chosen
			}
			if e = ws.Store.SaveTitle(ctx, p, turn.ConversationID, decision.Title); e != nil {
				return "", nil, e
			}
			if decision.Topic != "" && !learnerRoleMemoryEvidence(p.Role, question, decision.Evidence) {
				observations = append(observations, "未保存新的学习记忆：这段证据不是可确认归属于学习者本人的困难陈述。核对或纠正助手的回答不能算作学生薄弱点。")
			}
			if strings.TrimSpace(decision.Topic) != "" && len([]rune(decision.Topic)) <= 120 && learnerRoleMemoryEvidence(p.Role, question, decision.Evidence) {
				if e = ws.Store.Remember(ctx, p, decision.Topic, "对话 · "+turn.ConversationID+" / 消息 "+turn.ID, decision.Evidence); e != nil {
					return "", nil, e
				}
				savedNotes, readErr := ws.Store.Notes(ctx, p, false)
				if readErr != nil {
					return "", nil, readErr
				}
				for _, note := range savedNotes {
					if note.Source == "对话 · "+turn.ConversationID+" / 消息 "+turn.ID && note.Evidence == decision.Evidence {
						observations = append(observations, "系统保存回执：已将本次对话中的薄弱点「"+note.Topic+"」保存为当前用户的学习记忆；用户可在学习档案纠正或遗忘。此回执只确认保存，不代表教师确认。")
						break
					}
				}
			}
		}
		if decision.Tool == "" {
			break
		}
		var selected *candidate
		for i := range tools {
			if tools[i].ID == decision.Tool {
				selected = &tools[i]
				break
			}
		}
		if selected == nil {
			observations = append(observations, "模型选择了未配备的工具，未执行。")
			break
		}
		t := *selected
		digest := assistant.ExternalArgumentsDigest(t.ID, decision.Arguments)
		if used[digest] {
			observations = append(observations, "相同工具和参数已处理，未重复调用。")
			break
		}
		used[digest] = true
		number++
		if e = ws.Store.StartStep(ctx, p, turn, assistant.AgentStep{Number: number, Kind: "tool", Name: excerpt(t.Description, 100)}); e != nil {
			return "", nil, e
		}
		started = time.Now()
		result, needsConsent, e := ws.callCandidate(ctx, p, turn, profile.Version, t, decision.Arguments)
		state = "completed"
		if needsConsent {
			state = "needs_confirmation"
			result = "尚未发送任何问题内容：请先在本次会话确认要发送给外部服务的参数。"
		}
		if e != nil {
			state = "failed"
			result = "工具未能完成，未自动重发。"
			if ctx.Err() != nil {
				state = "cancelled"
			}
		}
		ws.finishStep(turn, number, state, result, time.Since(started))
		if authErr := ws.authorizeStep(ctx, p, turn, profile.Version); authErr != nil {
			return "", nil, authErr
		}
		observations = append(observations, t.ID+"："+excerpt(result, 1200))
		if e != nil || needsConsent {
			break
		}
		if stage == 6 {
			observations = append(observations, "已达到本轮六次工具上限，以下回答只总结实际取得的结果。")
		}
	}
	notes, e := ws.Store.Notes(ctx, p, ws.Reviews)
	return strings.Join(observations, "\n"), notes, e
}

// Conversation memory is more consequential than a transient answer. Require
// an attributable self-report; the model's topic label alone is not evidence.
// Quoted self-reports and other people's statements must not become the user's
// profile. Published teacher feedback uses its separate versioned projection.
var quotedMemoryEvidence = regexp.MustCompile("[“][^”]*[”]|[「][^」]*[」]|[‘][^’]*[’]|\"[^\"]*\"")
var selfReportedDifficulty = regexp.MustCompile(`(?i)(我[^。！？；;\n“”「」‘’"你他她]{0,24}(不会|不懂|不理解|没有掌握|还没掌握|没掌握|掌握不好|分不清|弄不清|容易弄混|容易忘记|经常弄错|经常把|总是弄混|总把|薄弱点|需要练习)|\bI\s+(struggle|have trouble|do not understand|don't understand|need to practi[cs]e)\b)`)

func learnerRoleMemoryEvidence(role, question, evidence string) bool {
	return role == "student" && learnerMemoryEvidence(question, evidence)
}

func learnerMemoryEvidence(question, evidence string) bool {
	if len([]rune(evidence)) < 2 || len([]rune(evidence)) > 320 || !strings.Contains(question, evidence) {
		return false
	}
	// Check the unquoted question as well: an excerpt must not lose the quote
	// marks that identified the speaker in the original utterance.
	unquoted := quotedMemoryEvidence.ReplaceAllString(question, "")
	return strings.Contains(unquoted, evidence) && selfReportedDifficulty.MatchString(evidence)
}

func plannerSkillSelection(requested []string, catalogue []map[string]any) ([]string, int) {
	allowed := map[string]bool{}
	for _, item := range catalogue {
		if id, ok := item["id"].(string); ok && id != "" {
			allowed[id] = true
		}
	}
	selected := []string{}
	omitted := 0
	for _, id := range requested {
		if !allowed[id] || len(selected) == 3 {
			omitted++
			continue
		}
		selected = append(selected, id)
		delete(allowed, id)
	}
	return selected, omitted
}
func (ws Workspace) authorizeStep(ctx context.Context, p identity.Principal, turn assistant.Turn, version int) error {
	current, e := ws.Store.Get(ctx, p, turn.ConversationID, turn.ID)
	if e != nil {
		return e
	}
	if current.Status != "generating" || !current.Deadline.After(time.Now()) {
		return context.Canceled
	}
	latest, e := ws.Store.Profile(ctx, p)
	if e != nil {
		return e
	}
	if latest.Version != version {
		return identity.ErrConflict
	}
	return ctx.Err()
}
func (ws Workspace) finishStep(turn assistant.Turn, n int, state, summary string, elapsed time.Duration) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = ws.Store.FinishStep(ctx, turn.ID, n, state, summary, elapsed)
}
func (ws Workspace) callCandidate(ctx context.Context, p identity.Principal, turn assistant.Turn, version int, t candidate, args map[string]any) (string, bool, error) {
	if e := ws.authorizeStep(ctx, p, turn, version); e != nil {
		return "", false, e
	}
	if t.external != nil {
		if !externalmcp.ValidArguments(t.externalTool.InputSchema, args) {
			return "", false, identity.ErrInvalid
		}
		old := *t.external
		fresh, credential, e := ws.Store.Connection(ctx, p, old.ID, ws.Vault)
		if e != nil {
			return "", false, e
		}
		if fresh.Version != old.Version || !fresh.Enabled || fresh.State != "ready" {
			return "", false, identity.ErrConflict
		}
		allowed, e := ws.Store.RequireConsent(ctx, p, turn.ConversationID, old, t.externalTool.Name, args)
		if e != nil {
			return "", false, e
		}
		if !allowed {
			return "", true, nil
		}
		session, tools, digest, e := externalmcp.Connect(ctx, fresh.Endpoint, credential)
		if e != nil {
			if errors.Is(e, externalmcp.ErrAuth) {
				_ = ws.Store.ConnectionTestResult(ctx, p, old, nil, "", e)
			}
			return "", false, e
		}
		if digest != old.Digest {
			e = ws.Store.ConnectionTestResult(ctx, p, old, tools, digest, nil)
			if e == nil {
				e = externalmcp.ErrChanged
			}
			return "", false, e
		}
		// Recheck after network discovery and immediately before sending user arguments.
		fresh, _, e = ws.Store.Connection(ctx, p, old.ID, ws.Vault)
		if e != nil {
			return "", false, e
		}
		if fresh.Version != old.Version || !fresh.Enabled {
			return "", false, identity.ErrConflict
		}
		if e = ws.authorizeStep(ctx, p, turn, version); e != nil {
			return "", false, e
		}
		result, e := session.Call(ctx, t.externalTool, args)
		fresh, _, authErr := ws.Store.Connection(ctx, p, old.ID, ws.Vault)
		if authErr != nil {
			return "", false, authErr
		}
		if fresh.Version != old.Version || !fresh.Enabled {
			return "", false, identity.ErrConflict
		}
		if errors.Is(e, externalmcp.ErrAuth) {
			_ = ws.Store.ConnectionTestResult(ctx, p, old, nil, "", e)
		}
		return result, false, e
	}
	if t.remote != nil {
		result, e := t.remote.Call(ctx, t.tool, args)
		return result, false, e
	}
	arg, _ := args["question"].(string)
	if arg == "" || len(args) != 1 || ws.Tool == nil {
		return "", false, identity.ErrInvalid
	}
	result, e := ws.Tool.CheckStep(ctx, arg)
	if e != nil {
		return "", false, e
	}
	if result.IsError || len(result.Content) == 0 {
		return "", false, identity.ErrUnavailable
	}
	return result.Content[0].Text, false, nil
}

// Preparation and both model phases run under the same turn deadline. The HTTP
// goroutine can still send heartbeats and accept cancellation while tools run.
type personalStream struct {
	open   func(context.Context) (assistant.Stream, error)
	mu     sync.Mutex
	closed bool
	stream assistant.Stream
}

func (s *personalStream) Next(ctx context.Context) (assistant.Event, error) {
	s.mu.Lock()
	st, closed := s.stream, s.closed
	s.mu.Unlock()
	if closed {
		return assistant.Event{}, context.Canceled
	}
	if st == nil {
		var err error
		st, err = s.open(ctx)
		if err != nil {
			return assistant.Event{}, err
		}
		s.mu.Lock()
		if s.closed {
			s.mu.Unlock()
			st.Close()
			return assistant.Event{}, context.Canceled
		}
		s.stream = st
		s.mu.Unlock()
	}
	return st.Next(ctx)
}
func (s *personalStream) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	if s.stream != nil {
		return s.stream.Close()
	}
	return nil
}
