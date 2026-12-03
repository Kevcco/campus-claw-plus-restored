package assignments

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

// Transcribe deliberately has no question, rubric or tool context: wrong answers
// must remain wrong in the transcription, rather than being silently corrected.
func Transcribe(ctx context.Context, generator assistant.Generator, attempt string, pages []assistant.VisionPage) (string, bool, error) {
	stream, err := generator.Open(ctx, assistant.Input{Attempt: attempt, Purpose: "transcription", Question: "逐字转录原图中的全部作答内容。保留错误答案、数字、单位、符号和换行，不解题、不纠错。", Sources: []string{}, Pages: pages})
	if err != nil {
		return "", false, err
	}
	defer stream.Close()
	var output strings.Builder
	for {
		event, e := stream.Next(ctx)
		if e != nil {
			return "", false, e
		}
		if event.Kind == "token" {
			if output.Len()+len(event.Text) > 64<<10 {
				return "", false, identity.ErrUnavailable
			}
			output.WriteString(event.Text)
		}
		if event.Kind == "done" {
			break
		}
	}
	return ParseTranscription([]byte(output.String()))
}

func ParseTranscription(raw []byte) (string, bool, error) {
	var out struct {
		Readable *bool   `json:"readable"`
		Text     *string `json:"text"`
		Reason   *string `json:"reason"`
	}
	if strictjson.Decode(raw, &out) != nil || out.Readable == nil || out.Text == nil || out.Reason == nil || !utf8.ValidString(*out.Text) || utf8.RuneCountInString(*out.Text) > 20000 || utf8.RuneCountInString(*out.Reason) > 500 {
		return "", false, identity.ErrUnavailable
	}
	if *out.Readable && strings.TrimSpace(*out.Text) != "" {
		return *out.Text, true, nil
	}
	if !*out.Readable && *out.Text == "" && strings.TrimSpace(*out.Reason) != "" {
		return "", false, nil
	}
	return "", false, identity.ErrUnavailable
}
