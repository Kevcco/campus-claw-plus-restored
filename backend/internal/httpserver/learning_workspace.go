package httpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documentparser"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type Workspace struct {
	SubjectCatalog *mysqlstore.Store
	Models         *assistant.Gateway
	Vault          *externalmcp.Vault
	Transcriber    assistant.Generator
	VisualRender   func(context.Context, string, []byte) ([]assistant.VisionPage, error)
	Planner        assistant.Generator
	Network        *classroommcp.ClassroomNetwork
	Reviews        bool
	Store          assistant.Store
	Parse          func(context.Context, string, []byte) documentparser.Result
	Recognize      func(context.Context, []byte) ([]byte, string)
	RecognizeLine  func(context.Context, []byte) ([]byte, string)
	Tool           arithmeticChecker
	ToolClass      string
}

func (h *assistantHTTP) workspaceAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	ctx, stop := context.WithTimeout(r.Context(), 50*time.Second)
	defer stop()
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(51 * time.Second))
	var token string
	if a := r.Header.Values("Authorization"); len(a) == 1 && strings.HasPrefix(a[0], "Bearer ") {
		token = strings.TrimPrefix(a[0], "Bearer ")
	}
	p, err := h.auth.Me(ctx, token)
	if err == nil {
		err = materials.Readable(p)
	}
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	if r.Method != "GET" {
		if a := r.Header.Values("Origin"); len(a) > 1 || len(a) == 1 && a[0] != h.origin {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
	}
	tail := strings.TrimPrefix(r.URL.Path, "/api/v1/learning-workspace/")
	parts := strings.Split(tail, "/")
	before := "0"
	if r.URL.RawQuery != "" && tail != "insights" && parts[0] != "practice" && parts[0] != "subjects" {
		before = r.URL.Query().Get("before")
		if r.Method != "GET" || !materials.ValidID(before) || r.URL.RawQuery != "before="+before || tail == "profile" {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
	}
	s := h.workspace.Store
	var out any
	switch {
	case parts[0] == "subjects":
		out, err = h.workspace.subjectCatalogAPI(ctx, r, p, parts)
	case parts[0] == "practice" && h.workspace.Reviews:
		out, err = h.practiceAPI(ctx, r, p, parts)
		if err != nil {
			writePracticeError(w, err)
			return
		}
	case tail == "insights" && r.Method == http.MethodGet && h.workspace.Reviews:
		out, err = h.workspace.learningInsights(ctx, r, p)
	case parts[0] == "personal-materials":
		out, err = h.workspace.personalMaterialsAPI(ctx, r, p, parts, before)
	case parts[0] == "assignment-labels" && r.URL.RawQuery == "":
		out, err = h.workspace.assignmentLabelsAPI(ctx, r, p, parts)
	case parts[0] == "courses" || parts[0] == "teaching":
		err = identity.ErrNotFound
	case parts[0] == "rechecks":
		out, err = h.rechecksAPI(ctx, r, p, parts, before)
	case len(parts) == 3 && materials.ValidID(parts[0]) && materials.ValidID(parts[1]) && parts[2] == "evidence-review" && r.URL.RawQuery == "":
		if r.Method == "GET" {
			out, err = s.EvidenceReview(ctx, p, parts[0], parts[1])
		} else {
			err = identity.ErrNotFound
		}
	case parts[0] == "models" && r.URL.RawQuery == "":
		out, err = h.workspace.modelsAPI(ctx, r, p, parts)
	case len(parts) == 3 && materials.ValidID(parts[0]) && materials.ValidID(parts[1]) && parts[2] == "evidence" && r.URL.RawQuery == "":
		if r.Method == "GET" {
			out, err = s.Evidence(ctx, p, parts[0], parts[1])
		} else if r.Method == "PUT" {
			var in struct {
				AnswerSHA  string `json:"answer_sha256"`
				Reason     string `json:"reason"`
				Correction string `json:"correction"`
				Version    *int   `json:"version"`
				State      string `json:"state"`
			}
			if err = workspaceBody(r, &in); err == nil {
				if in.Version == nil {
					err = identity.ErrInvalid
				} else {
					err = s.CorrectAnswer(ctx, p, parts[0], parts[1], assistant.AnswerCorrection{AnswerSHA: in.AnswerSHA, Reason: in.Reason, Correction: in.Correction, Version: *in.Version, State: in.State})
				}
			}
			if err == nil {
				out, err = s.Evidence(ctx, p, parts[0], parts[1])
			}
		} else {
			err = identity.ErrNotFound
		}
	case parts[0] == "connections" && r.URL.RawQuery == "":
		out, err = h.workspace.connectionsAPI(ctx, r, p, parts)
	case len(parts) == 2 && materials.ValidID(parts[0]) && parts[1] == "consents" && r.URL.RawQuery == "":
		if r.Method == "GET" {
			out, err = s.Consents(ctx, p, parts[0])
		} else if r.Method == "POST" {
			var in assistant.ExternalConsent
			if e := workspaceBody(r, &in); e != nil {
				err = e
			} else {
				err = s.ApproveConsent(ctx, p, parts[0], in)
				out = map[string]bool{"saved": err == nil}
			}
		} else {
			err = identity.ErrNotFound
		}
	case len(parts) == 3 && materials.ValidID(parts[0]) && materials.ValidID(parts[1]) && parts[2] == "steps" && r.Method == "GET" && r.URL.RawQuery == "":
		out, err = s.Steps(ctx, p, parts[0], parts[1])
	case tail == "skills/trial" && r.Method == "POST":
		out, err = h.skillTrial(ctx, r, p)
	case tail == "feedback" && r.Method == "GET" && h.workspace.Reviews:
		out, err = s.FeedbackQueue(ctx, p)
	case tail == "feedback/read" && r.Method == "POST" && h.workspace.Reviews:
		var data struct {
			Submission string `json:"submission_id"`
			Version    int    `json:"publication_version"`
		}
		raw, e := strictjson.Read(r.Body)
		if e != nil || strictjson.Decode(raw, &data) != nil || !materials.ValidID(data.Submission) || data.Version < 2 {
			err = identity.ErrInvalid
		} else {
			err = s.MarkFeedbackRead(ctx, p, data.Submission, data.Version)
			out = map[string]bool{"read": err == nil}
		}
	case tail == "profile" && r.Method == "GET":
		out, err = s.Profile(ctx, p)
	case tail == "profile" && r.Method == "PUT":
		var v assistant.Profile
		var raw []byte
		media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if media != "application/json" {
			err = identity.ErrInvalid
			break
		}
		raw, err = io.ReadAll(io.LimitReader(r.Body, (1<<20)+1))
		if err != nil || len(raw) > 1<<20 || strictjson.Decode(raw, &v) != nil {
			err = identity.ErrInvalid
		} else if v.VisualMode == "vision" && h.workspace.VisualRender == nil {
			err = identity.ErrUnavailable
		} else {
			out, err = s.SaveProfile(ctx, p, v)
		}
	case tail == "notes" && r.Method == "GET":
		out, err = s.Notes(ctx, p, h.workspace.Reviews)
	case tail == "notes/correct" && r.Method == "POST":
		var in struct {
			Original string `json:"original"`
			Topic    string `json:"topic"`
			Evidence string `json:"evidence"`
			Version  int    `json:"version"`
		}
		if err = workspaceBody(r, &in); err == nil {
			err = s.CorrectNote(ctx, p, in.Original, in.Topic, in.Evidence, in.Version, h.workspace.Reviews)
			out = map[string]bool{"saved": err == nil}
		}
	case (tail == "notes/forget" || tail == "services/discover") && r.Method == "POST":
		var data struct {
			Value string `json:"value"`
		}
		raw, e := strictjson.Read(r.Body)
		if e != nil || strictjson.Decode(raw, &data) != nil {
			err = identity.ErrInvalid
			break
		}
		if tail == "notes/forget" {
			err = s.Forget(ctx, p, data.Value)
			out = map[string]bool{"forgotten": true}
			break
		}
		if p.ClassID != h.workspace.ToolClass {
			err = identity.ErrForbidden
			break
		}
		if !classroommcp.ServiceURL(data.Value) {
			err = identity.ErrInvalid
			break
		}
		_, tools, e := h.workspace.Network.Connect(ctx, data.Value)
		if e != nil {
			err = identity.ErrUnavailable
			break
		}
		out = tools
	case tail == "history" && r.Method == "GET":
		out, err = s.Conversations(ctx, p, before)
	case len(parts) == 2 && materials.ValidID(parts[0]) && parts[1] == "history" && r.Method == "GET":
		var rows []assistant.HistoryRow
		var files []assistant.Attachment
		rows, err = s.History(ctx, p, parts[0], before, 20)
		if err == nil {
			files, err = s.Files(ctx, p, parts[0])
		}
		out = map[string]any{"turns": rows, "files": files}
	case len(parts) == 2 && materials.ValidID(parts[0]) && parts[1] == "files" && r.Method == "POST":
		if err = s.Owns(ctx, p, parts[0]); err == nil {
			out, err = h.workspace.upload(ctx, r, p, parts[0])
		}
	default:
		err = identity.ErrNotFound
	}
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	_ = json.NewEncoder(w).Encode(out)
}

func readWorkspaceFile(r *http.Request) (string, []byte, error) {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return "", nil, identity.ErrInvalid
	}
	const maxFile = 4 << 20
	raw, err := io.ReadAll(io.LimitReader(r.Body, 6<<20))
	var file struct {
		Name string `json:"name"`
		Data string `json:"data"`
	}
	if err != nil || len(raw) >= 6<<20 || strictjson.Decode(raw, &file) != nil || !materials.Text(file.Name, 1, 160) || strings.ContainsAny(file.Name, "/\\") {
		return "", nil, identity.ErrInvalid
	}
	data, err := base64.StdEncoding.Strict().DecodeString(file.Data)
	if err != nil || len(data) == 0 || len(data) > maxFile {
		return "", nil, identity.ErrInvalid
	}
	return file.Name, data, nil
}

func (ws Workspace) upload(ctx context.Context, r *http.Request, p identity.Principal, id string) (any, error) {
	name, data, err := readWorkspaceFile(r)
	if err != nil {
		return nil, err
	}
	var original []byte
	var body string
	ext := strings.ToLower(filepath.Ext(name))
	if ws.VisualRender != nil && (ext == ".pdf" || ext == ".png" || ext == ".jpg" || ext == ".jpeg") {
		// Validate the original with the existing upload boundary. An empty OCR
		// result remains an honest unreadable attachment, available for vision.
		body, err = ws.extractAssignmentFile(ctx, name, data)
		if err == nil {
			original = data
		}
	} else {
		body, err = ws.extractFile(ctx, name, data)
	}
	if err != nil {
		return nil, err
	}
	if err = ws.Store.AttachOriginal(ctx, p, id, name, body, original); err != nil {
		return nil, err
	}
	return assistant.Attachment{Name: name}, nil
}

func (ws Workspace) extractFile(ctx context.Context, name string, data []byte) (string, error) {
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
	var body string
	var err error
	switch ext {
	case "txt":
		body, err = attachmentText(data)
	case "pdf", "docx":
		if ext == "pdf" && !bytes.HasPrefix(data, []byte("%PDF-")) || ext == "docx" && !bytes.HasPrefix(data, []byte("PK\x03\x04")) {
			return "", identity.ErrInvalid
		}
		if ws.Parse == nil {
			return "", identity.ErrUnavailable
		}
		d := ws.Parse(ctx, ext, data)
		body = d.Body
		if d.Status == "needs_ocr" && ext == "pdf" {
			body, err = ws.ocr(ctx, data)
		} else if d.FailureReason != "" {
			err = identity.ErrInvalid
		}
	case "png", "jpg", "jpeg":
		kind := http.DetectContentType(data)
		if ext == "png" && kind != "image/png" || ext != "png" && kind != "image/jpeg" {
			return "", identity.ErrInvalid
		}
		body, err = ws.ocr(ctx, data)
	default:
		return "", identity.ErrInvalid
	}
	if err != nil {
		return "", err
	}
	body = strings.TrimSpace(body)
	if body == "" || utf8.RuneCountInString(body) > 100000 {
		return "", identity.ErrInvalid
	}
	return body, nil
}
func (ws Workspace) ocr(ctx context.Context, data []byte) (string, error) {
	if ws.Recognize == nil {
		return "", identity.ErrUnavailable
	}
	raw, reason := ws.Recognize(ctx, data)
	if reason != "" {
		return "", identity.ErrInvalid
	}
	source, _, err := ocrreview.DecodeSource(raw)
	return source.Body, err
}

func excerpt(text string, n int) string {
	r := []rune(text)
	if len(r) > n {
		return string(r[:n]) + "…"
	}
	return text
}

func (ws Workspace) context(ctx context.Context, p identity.Principal, id string, turn assistant.Turn, question string, citations []materials.Citation, selectedSources []assistant.EvidenceSource) ([]string, error) {
	scope := classscope.From(ctx)
	if scope != nil {
		if _, e := (&mysqlstore.Store{DB: ws.Store.DB}).ResolveContext(ctx, p, scope.Selection); e != nil {
			return nil, e
		}
	}
	profile, err := ws.Store.Profile(ctx, p)
	if err != nil {
		return nil, err
	}
	if strings.HasPrefix(question, "记住") {
		for _, field := range []struct {
			prefix string
			dest   *string
		}{{"记住我的年级：", &profile.Grade}, {"记住我的进度：", &profile.Progress}, {"记住我的薄弱点：", &profile.Topics}} {
			if value, ok := strings.CutPrefix(question, field.prefix); ok && strings.TrimSpace(value) != "" && utf8.RuneCountInString(value) <= 320 {
				*field.dest = strings.TrimSpace(value)
				profile, err = ws.Store.SaveProfile(ctx, p, profile)
				if err != nil {
					return nil, err
				}
				break
			}
		}
	}
	history, err := ws.Store.History(ctx, p, id, turn.ID, 6)
	if err != nil {
		return nil, err
	}
	files, err := ws.Store.Files(ctx, p, id)
	if err != nil {
		return nil, err
	}
	// Keep instructions separate from untrusted excerpts, history and tool observations.
	type pair struct {
		Question string
		Answer   string
	}
	var recent []pair
	for i := len(history) - 1; i >= 0; i-- {
		row := history[i]
		if row.Status == "completed" {
			recent = append(recent, pair{excerpt(row.Question, 180), excerpt(row.Answer, 320)})
		}
	}
	if scope != nil || len(selectedSources) > 0 {
		recent = nil
	} // Prior answers may cite material outside the explicitly selected scope.
	skills := []string{}
	selected, err := ws.Store.EquippedSkills(ctx, p, profile, question)
	if err != nil {
		return nil, err
	}
	if scope != nil {
		// Restrict planner metadata and loaded packages to the existing selected
		// skills; a preset does not create a second skill or credential system.
		allowed := map[string]bool{}
		for _, id := range scope.Skills {
			allowed[id] = true
		}
		filtered := profile.Skills[:0]
		for _, item := range profile.Skills {
			if item.Package != nil && allowed[item.Package.ID] {
				filtered = append(filtered, item)
				delete(allowed, item.Package.ID)
			}
		}
		if len(allowed) != 0 {
			return nil, identity.ErrConflict
		}
		profile.Skills = filtered
		selected, err = ws.Store.ChosenSkills(ctx, p, profile, scope.Skills)
		if err != nil {
			return nil, err
		}
	}

	evidence := []assistant.EvidenceSource{}
	quotes := []string{}
	fileText := map[string]string{}
	for _, source := range selectedSources {
		evidence = append(evidence, source)
		passage := "[" + source.Label + "] " + source.Name + "\n" + source.Text
		if source.Kind == "personal_note" {
			fileText["个人笔记 "+source.Label] = passage
		} else {
			quotes = append(quotes, passage)
		}
	}
	for _, citation := range citations {
		chars := []rune(citation.Quote)
		if len(chars) > 350 {
			chars = chars[:350]
		}
		citation.Quote = string(chars)
		citation.CharEnd = citation.CharStart + len(chars)
		label := fmt.Sprintf("资料%d", len(evidence)+1)
		evidence = append(evidence, assistant.EvidenceSource{Label: label, Kind: "class_material", Name: citation.Title, Text: citation.Quote, Version: fmt.Sprint(citation.MaterialVersion), Citation: &citation})
		quotes = append(quotes, "["+label+"] "+citation.Quote)
	}
	if scope != nil {
		for _, source := range scope.Documents {
			label := fmt.Sprintf("资料%d", len(evidence)+1)
			doc := source
			evidence = append(evidence, assistant.EvidenceSource{Label: label, Kind: "course_document", Name: doc.Name, Text: doc.Text, Version: doc.Version, Document: &doc})
			quotes = append(quotes, "["+label+"] "+doc.Text)
		}
	}
	for i, f := range files {
		passage, _ := assistant.Passage(f.Text, question)
		if strings.TrimSpace(passage) == "" {
			continue
		}
		label := fmt.Sprintf("资料%d", len(evidence)+1)
		digest := sha256.Sum256([]byte(f.Text))
		evidence = append(evidence, assistant.EvidenceSource{Label: label, Kind: "personal_file", Name: f.Name, Text: passage, Version: fmt.Sprintf("%x", digest)})
		fileText[f.Name+" #"+string(rune('1'+i))] = "[" + label + "] " + passage
	}
	var toolResult string
	var notes []assistant.LearningNote
	if err = ws.Store.RecordEvidence(ctx, p, turn, evidence); err != nil {
		return nil, err
	}
	if ws.Planner != nil {
		toolResult, notes, err = ws.adapt(ctx, p, turn, question, profile, &selected)
		if err != nil {
			return nil, err
		}
	} else if ws.Tool != nil && ws.ToolClass == p.ClassID {
		for _, item := range profile.Tools {
			command := item.Name
			if !strings.HasPrefix(question, command) && item.Name == "核对算式" {
				command = "核对"
			}
			rest, matches := strings.CutPrefix(question, command)
			if item.Enabled && item.Value == "check-arithmetic-step" && matches && strings.TrimSpace(rest) != "" {
				expression := strings.TrimLeftFunc(rest, func(r rune) bool { return unicode.IsSpace(r) || r == '：' || r == ':' })
				result, e := ws.Tool.CheckStep(ctx, expression)
				if e != nil {
					return nil, e
				}
				if len(result.Content) > 0 {
					toolResult = excerpt(result.Content[0].Text, 450)
				}
				break
			}
		}
	}
	for _, item := range selected {
		skills = append(skills, item.Value)
	}
	if len(notes) > 12 {
		notes = notes[:12]
	}
	raw, err := json.Marshal(map[string]any{"role": p.Role, "personal_prompt": profile.Prompt, "skills": skills, "grade": profile.Grade, "progress": profile.Progress, "weak_topics": profile.Topics, "history": recent, "files": fileText, "class_excerpts": quotes, "tool_observation": toolResult, "learned_topics": notes})
	if err != nil {
		return nil, err
	}
	if err = ws.Store.RecordSkills(ctx, p, id, turn.ID, profile.Version, selected); err != nil {
		return nil, err
	}
	return []string{string(raw)}, nil
}
