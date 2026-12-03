package assignments

import (
	"context"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"strings"
	"testing"
)

func TestTranscriptionClosedResult(t *testing.T) {
	for _, test := range []struct {
		raw, text       string
		readable, valid bool
	}{
		{`{"readable":true,"text":"376÷100=37.6米\n错误答案也保留","reason":""}`, "376÷100=37.6米\n错误答案也保留", true, true},
		{`{"readable":false,"text":"","reason":"空白"}`, "", false, true},
		{`{"readable":true,"text":"","reason":""}`, "", false, false},
		{`{"readable":false,"text":"猜测的文字","reason":"模糊"}`, "", false, false},
		{`{"readable":true,"text":"3.76","reason":"","score":100}`, "", false, false},
		{`{"readable":true,"text":"未写完`, "", false, false},
		{`{"readable":false,"text":"","reason":""}`, "", false, false},
		{`{"readable":true,"text":"` + strings.Repeat("字", 20001) + `","reason":""}`, "", false, false},
	} {
		text, readable, e := ParseTranscription([]byte(test.raw))
		if (e == nil) != test.valid || test.valid && (text != test.text || readable != test.readable) {
			t.Fatalf("result valid=%v readable=%v error=%v", test.valid, readable, e)
		}
	}
}

type transcriptionGenerator struct {
	input  assistant.Input
	events []assistant.Event
	err    error
	closed bool
}

func (g *transcriptionGenerator) Open(_ context.Context, input assistant.Input) (assistant.Stream, error) {
	g.input = input
	return g, nil
}
func (g *transcriptionGenerator) Next(ctx context.Context) (assistant.Event, error) {
	if ctx.Err() != nil {
		return assistant.Event{}, ctx.Err()
	}
	if len(g.events) == 0 {
		return assistant.Event{}, g.err
	}
	e := g.events[0]
	g.events = g.events[1:]
	return e, nil
}
func (g *transcriptionGenerator) Close() error { g.closed = true; return nil }
func TestTranscriptionRequiresTerminalAndCloses(t *testing.T) {
	for _, done := range []bool{false, true} {
		g := &transcriptionGenerator{events: []assistant.Event{{Kind: "token", Text: `{"readable":true,"text":"1+1=3","reason":""}`}}, err: assistant.ErrInterrupted}
		if done {
			g.events = append(g.events, assistant.Event{Kind: "done"})
		}
		_, _, e := Transcribe(context.Background(), g, strings.Repeat("1", 32), []assistant.VisionPage{{FileID: strings.Repeat("2", 32)}})
		if (e == nil) != done || !g.closed || g.input.Purpose != "transcription" || len(g.input.Sources) != 0 {
			t.Fatal("missing completion or wrong context", e)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	g := &transcriptionGenerator{}
	if _, _, e := Transcribe(ctx, g, "", nil); !errors.Is(e, context.Canceled) || !g.closed {
		t.Fatal("cancel not propagated")
	}
}
