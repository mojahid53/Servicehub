// Package gobundle embeds the ServiceHub Go sample project that the React
// "Go Project" page shows and offers as servicehub-go.zip.
//
// files.json is the source of these files: edit it directly to change what
// the page shows and what the zip contains.
package gobundle

import (
	_ "embed"
	"encoding/json"
)

//go:embed files.json
var filesJSON []byte

type File struct {
	Path         string `json:"path"`
	Category     string `json:"category"`
	Summary      string `json:"summary"`
	BeginnerNote string `json:"beginnerNote"`
	Content      string `json:"content"`
}

// Files returns the bundled project files in display order.
func Files() ([]File, error) {
	var payload struct {
		Files []File `json:"files"`
	}
	if err := json.Unmarshal(filesJSON, &payload); err != nil {
		return nil, err
	}
	return payload.Files, nil
}
