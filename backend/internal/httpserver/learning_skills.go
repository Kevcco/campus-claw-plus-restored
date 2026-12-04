package httpserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

type publishedSkillReader interface {
	PublishedSkillFeedback(context.Context, identity.Principal, string, uint64, string) (teachingskills.Feedback, error)
}

type skillRoute struct {
	guide       bool
	resource    string
	publication uint64
	criterion   string
}

func learningSkillRoute(path string) (skillRoute, bool) {
	if rest, prefix := strings.CutPrefix(path, "/api/v1/conversations/"); prefix {
		id, suffix := strings.CutSuffix(rest, "/skills/guided-solving")
		if suffix && materials.ValidID(id) {
			return skillRoute{guide: true, resource: id}, true
		}
	}
	correctionSuffix, explain := strings.CutSuffix(path, "/explanation")
	if explain {
		route := routeGrade(correctionSuffix + "/correction")
		integer, err := strconv.ParseUint(route.publication, 10, 64)
		if route.kind == "correction" && err == nil && integer >= 2 && strconv.FormatUint(integer, 10) == route.publication &&
			materials.ValidID(route.submission) && materials.ValidID(route.criterion) {
			return skillRoute{resource: route.submission, publication: integer, criterion: route.criterion}, true
		}
	}
	return skillRoute{}, false
}

func LearningSkillsHandler(logger *slog.Logger, auth materialAuthenticator, owner conversationOwner,
	feedback publishedSkillReader, skills teachingskills.Service, origin string, fallback http.Handler) http.Handler {
	handler := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		route, _ := learningSkillRoute(r.URL.Path)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if r.Method != "POST" {
			w.Header().Set("Allow", "POST")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		ctx, stop := context.WithTimeout(r.Context(), assistant.GenerationLimit)
		defer stop()
		deadline, _ := ctx.Deadline()
		_ = http.NewResponseController(w).SetWriteDeadline(deadline.Add(time.Second))
		bounded, done := businessRequest(w, r.WithContext(ctx))
		defer done()
		p, token, err := skillPrincipal(bounded, auth)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		if !route.guide && p.Role != "student" {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		if values := r.Header.Values("Origin"); len(values) > 1 || len(values) == 1 && values[0] != origin {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		key, question, err := readSkillInput(bounded, route.guide)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		var snapshot teachingskills.Feedback
		if route.guide {
			err = owner.Owns(bounded.Context(), p, route.resource)
		} else {
			snapshot, err = feedback.PublishedSkillFeedback(bounded.Context(), p, route.resource, route.publication, route.criterion)
		}
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		digest := sha256.Sum256([]byte(strings.Join([]string{"teaching-skill:v1", p.UserID, p.ClassID, r.URL.Path, key}, "\x00")))
		attempt := hex.EncodeToString(digest[:16])
		var result teachingskills.Reply
		if route.guide {
			result, err = skills.Guide(ctx, p, attempt, question)
		} else {
			result, err = skills.Explain(ctx, p, attempt, "请解释评分项指出的问题，并给出订正思路。", snapshot)
		}
		if err != nil {
			switch {
			case errors.Is(err, assistant.ErrBudget), errors.Is(err, assistant.ErrCapacity):
				w.Header().Set("Retry-After", "15")
				writeIdentityCode(w, 429, "RATE_LIMITED", "生成额度不足或该请求已受理")
			case errors.Is(err, context.DeadlineExceeded), errors.Is(err, identity.ErrTimeout):
				writeIdentityError(w, identity.ErrTimeout)
			case errors.Is(err, identity.ErrInvalid), errors.Is(err, identity.ErrConflict), errors.Is(err, identity.ErrNotFound),
				errors.Is(err, identity.ErrForbidden), errors.Is(err, identity.ErrUnauthenticated):
				writeIdentityError(w, err)
			default:
				writeIdentityError(w, identity.ErrUnavailable)
			}
			return
		}
		latest, err := auth.Me(ctx, token)
		if err == nil {
			if latest.UserID != p.UserID || latest.ClassID != p.ClassID || latest.SessionID != p.SessionID ||
				latest.SessionVersion != p.SessionVersion || latest.Role != p.Role {
				err = identity.ErrUnauthenticated
			} else if route.guide {
				err = owner.Owns(ctx, latest, route.resource)
			} else {
				_, err = feedback.PublishedSkillFeedback(ctx, latest, route.resource, route.publication, route.criterion)
			}
		}
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		_ = json.NewEncoder(w).Encode(result)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := learningSkillRoute(r.URL.Path); !ok {
			fallback.ServeHTTP(w, r)
			return
		}
		handler.ServeHTTP(w, r)
	})
}

func skillPrincipal(r *http.Request, auth materialAuthenticator) (identity.Principal, string, error) {
	var token string
	if values := r.Header.Values("Authorization"); len(values) == 1 && strings.HasPrefix(values[0], "Bearer ") {
		token = strings.TrimPrefix(values[0], "Bearer ")
	}
	p, err := auth.Me(r.Context(), token)
	if err == nil {
		err = materials.Readable(p)
	}
	return p, token, err
}

func readSkillInput(r *http.Request, guide bool) (string, string, error) {
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" || len(r.Header.Values("Content-Type")) != 1 || r.URL.RawQuery != "" {
		return "", "", identity.ErrInvalid
	}
	raw, err := strictjson.Read(r.Body)
	if err != nil {
		if !errors.Is(err, strictjson.ErrTooLarge) {
			err = requestReadError(r.Context(), err)
		}
		return "", "", err
	}
	if guide {
		var input struct {
			Key      string `json:"request_key"`
			Question string `json:"question"`
		}
		if strictjson.Decode(raw, &input) != nil || !materials.ValidKey(input.Key) ||
			!materials.Text(input.Question, 1, 2000) || strings.TrimSpace(input.Question) == "" {
			return "", "", identity.ErrInvalid
		}
		return input.Key, input.Question, nil
	}
	var input struct {
		Key string `json:"request_key"`
	}
	if strictjson.Decode(raw, &input) != nil || !materials.ValidKey(input.Key) {
		return "", "", identity.ErrInvalid
	}
	return input.Key, "", nil
}
