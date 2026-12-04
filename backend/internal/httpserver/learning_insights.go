package httpserver

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

func (ws Workspace) learningInsights(ctx context.Context, r *http.Request, p identity.Principal) (any, error) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, identity.ErrInvalid
	}
	f := assistant.InsightsFilter{Page: 1, Days: "7", Detail: "mistakes"}
	for key, values := range query {
		if len(values) != 1 {
			return nil, identity.ErrInvalid
		}
		value := values[0]
		switch key {
		case "days":
			f.Days = value
		case "detail":
			f.Detail = value
		case "state":
			f.State = value
		case "subject":
			f.Subject = &value
		case "topic":
			f.Topic = &value
		case "page":
			f.Page, err = strconv.Atoi(value)
			if err != nil || strconv.Itoa(f.Page) != value {
				return nil, identity.ErrInvalid
			}
		default:
			return nil, identity.ErrInvalid
		}
	}
	return ws.Store.LearningInsights(ctx, p, f)
}
