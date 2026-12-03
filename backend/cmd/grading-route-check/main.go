// Offline evaluator for the exact application route policy. It has no network,
// database or model capability and only processes the supplied fixture bytes.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"os"
)

func main() {
	scan := bufio.NewScanner(os.Stdin)
	scan.Buffer(make([]byte, 4096), 32<<20)
	for scan.Scan() {
		var in struct {
			ID     string
			Answer string
			Files  []assignments.File
			Pages  map[string][]struct {
				assistant.VisionPage
				TextOnly bool `json:"text_only"`
			}
		}
		if err := json.Unmarshal(scan.Bytes(), &in); err != nil {
			fmt.Fprintln(os.Stderr, "invalid route fixture")
			os.Exit(1)
		}
		result := assignmentgrading.RecommendRoute(context.Background(), in.Answer, in.Files, func(_ context.Context, id string, _ []byte) ([]assistant.VisionPage, error) {
			out := []assistant.VisionPage{}
			for _, p := range in.Pages[id] {
				p.Geometry = &assistant.PageGeometry{TextOnly: p.TextOnly}
				out = append(out, p.VisionPage)
			}
			return out, nil
		})
		if err := json.NewEncoder(os.Stdout).Encode(map[string]any{"id": in.ID, "route": result}); err != nil {
			os.Exit(1)
		}
	}
	if scan.Err() != nil {
		os.Exit(1)
	}
}
