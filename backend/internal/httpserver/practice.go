package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func practiceQuery(r *http.Request, allowed ...string) (url.Values, int, error) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, 0, identity.ErrInvalid
	}
	for key, values := range q {
		if len(values) != 1 || !slices.Contains(allowed, key) || values[0] == "" {
			return nil, 0, identity.ErrInvalid
		}
	}
	page := 1
	if value := q.Get("page"); value != "" {
		page, err = strconv.Atoi(value)
		if err != nil || page < 1 || page > 1000000 || strconv.Itoa(page) != value {
			return nil, 0, identity.ErrInvalid
		}
	}
	return q, page, nil
}

func practiceBody(r *http.Request, out any) error {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return identity.ErrInvalid
	}
	raw, err := strictjson.Read(r.Body)
	if err != nil {
		return err
	}
	return strictjson.Decode(raw, out)
}

func (h *assistantHTTP) practiceAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string) (any, error) {
	if len(parts) < 2 {
		return nil, identity.ErrNotFound
	}
	s := h.workspace.Store
	action := parts[1]
	if action != "assignments" && action != "from" && p.Role != "teacher" {
		return nil, identity.ErrForbidden
	}
	get := r.Method == http.MethodGet
	if get && (r.ContentLength != 0 || len(r.TransferEncoding) > 0) {
		return nil, identity.ErrInvalid
	}
	if get && len(parts) == 2 && action == "candidates" {
		q, page, err := practiceQuery(r, "subject", "topic", "as_of", "days", "page")
		if err != nil {
			return nil, err
		}
		return s.PracticeCandidates(ctx, p, q.Get("subject"), q.Get("topic"), q.Get("days"), q.Get("as_of"), page)
	}
	if get && len(parts) == 2 && action == "drafts" {
		_, page, err := practiceQuery(r, "page")
		if err != nil {
			return nil, err
		}
		return s.PracticeDrafts(ctx, p, page)
	}
	if r.URL.RawQuery != "" {
		return nil, identity.ErrInvalid
	}
	if get && len(parts) == 5 && action == "from" && materials.ValidID(parts[2]) && materials.ValidID(parts[4]) {
		version, err := strconv.ParseUint(parts[3], 10, 53)
		if err != nil || version < 2 || strconv.FormatUint(version, 10) != parts[3] {
			return nil, identity.ErrInvalid
		}
		return s.PracticeFrom(ctx, p, parts[2], version, parts[4])
	}
	if get && len(parts) == 3 && action == "assignments" && materials.ValidID(parts[2]) {
		return s.PracticeAssignment(ctx, p, parts[2])
	}
	if action != "drafts" || len(parts) > 2 && !materials.ValidID(parts[2]) {
		return nil, identity.ErrNotFound
	}
	if get && len(parts) == 3 {
		return s.PracticeDraft(ctx, p, parts[2])
	}
	if (len(parts) == 2 && r.Method == http.MethodPost) || (len(parts) == 3 && r.Method == http.MethodPut) {
		var in assistant.PracticeDraftInput
		if err := practiceBody(r, &in); err != nil {
			return nil, err
		}
		id := ""
		if len(parts) == 3 {
			id = parts[2]
		}
		return s.SavePracticeDraft(ctx, p, id, in)
	}
	if len(parts) != 4 || r.Method != http.MethodPost {
		return nil, identity.ErrNotFound
	}
	var in struct {
		Version uint64 `json:"expected_version"`
		Request string `json:"request_id"`
	}
	if err := practiceBody(r, &in); err != nil {
		return nil, err
	}
	if in.Version == 0 || len(in.Request) != 32 || strings.Trim(in.Request, "0123456789abcdef") != "" {
		return nil, identity.ErrInvalid
	}
	switch parts[3] {
	case "publish":
		return s.PublishPractice(ctx, p, parts[2], in.Request, in.Version)
	case "generate":
		return h.generatePractice(ctx, p, parts[2], in.Request, in.Version)
	}
	return nil, identity.ErrNotFound
}

func (h *assistantHTTP) generatePractice(ctx context.Context, p identity.Principal, id, request string, version uint64) (any, error) {
	if h.model == nil {
		return nil, identity.ErrUnavailable
	}
	s := h.workspace.Store
	generation, fresh, err := s.BeginPracticeGeneration(ctx, p, id, request, version)
	if err != nil || !fresh {
		return generation.Suggestion, err
	}
	data, err := json.Marshal(struct {
		Topic   string `json:"topic"`
		Excerpt string `json:"excerpt"`
	}{generation.Topic, generation.Suggestion.Excerpt})
	if err != nil {
		return nil, err
	}
	call, stop := context.WithTimeout(identity.WithModelPrincipal(ctx, p), 40*time.Second)
	defer stop()
	stream, err := h.model.Open(call, assistant.Input{Attempt: generation.Attempt, Purpose: "knowledge-point-practice", Question: "请根据知识点和本班讲义摘录起草一至两道复练题及评分标准。", Sources: []string{string(data)}})
	if err != nil {
		return nil, err
	}
	defer stream.Close()
	var content strings.Builder
	for {
		event, err := stream.Next(call)
		if err != nil {
			return nil, err
		}
		if event.Kind == "token" && content.Len()+len(event.Text) <= 64000 {
			content.WriteString(event.Text)
			continue
		}
		if event.Kind == "done" {
			var result struct {
				Questions []assistant.PracticeQuestion `json:"questions"`
			}
			if strictjson.Decode([]byte(content.String()), &result) == nil {
				out, err := s.FinishPracticeGeneration(ctx, p, id, version, generation.Attempt, result.Questions)
				if !errors.Is(err, assistant.ErrPracticeSuggestion) {
					return out, err
				}
			}
		}
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		err = s.FailPracticeSuggestion(cleanup, id, generation.Attempt)
		cancel()
		if err != nil {
			return nil, err
		}
		return nil, assistant.ErrPracticeSuggestion
	}
}

func writePracticeError(w http.ResponseWriter, err error) {
	var selection *assistant.PracticeSelectionConflict
	switch {
	case errors.As(err, &selection):
		writeIdentityCode(w, 409, "PRACTICE_SELECTION_CHANGED", selection.Error())
	case errors.Is(err, assistant.ErrPracticeSource):
		writeIdentityCode(w, 409, "PRACTICE_SOURCE_CHANGED", assistant.ErrPracticeSource.Error())
	case errors.Is(err, assistant.ErrPracticeUnknown):
		writeIdentityCode(w, 409, "PRACTICE_GENERATION_UNKNOWN", assistant.ErrPracticeUnknown.Error())
	case errors.Is(err, assistant.ErrPracticeSuggestion):
		writeIdentityCode(w, 422, "PRACTICE_SUGGESTION_UNAVAILABLE", assistant.ErrPracticeSuggestion.Error())
	case errors.Is(err, identity.ErrConflict):
		writeIdentityCode(w, 409, "CONFLICT", "草稿、名单或反馈已有更新，请刷新后重新确认")
	case errors.Is(err, assistant.ErrBudget):
		writeIdentityCode(w, 429, "BUDGET_UNAVAILABLE", "模型当前额度不足，可手工编题")
	case errors.Is(err, context.DeadlineExceeded):
		writeIdentityCode(w, 504, "UPSTREAM_TIMEOUT", "请求超时，请核对草稿后再继续")
	default:
		writeIdentityError(w, err)
	}
}
