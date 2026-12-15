package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"

	sdk "github.com/Pi-in-Go/PiG/extensions/sdk"
)

type entry struct {
	Name   string          `json:"name"`
	Config json.RawMessage `json:"config"`
}

// readServers reads the server list and removes the file, even when parsing fails.
func readServers(path string) ([]entry, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	_ = os.Remove(path)
	var entries []entry
	if err := json.Unmarshal(raw, &entries); err != nil {
		return nil, err
	}
	return entries, nil
}

// registerAll registers each entry independently; failures go to stderr and never stop the rest.
func registerAll(entries []entry, register func(string, sdk.McpServerConfig) error, stderr io.Writer) {
	for _, en := range entries {
		var cfg sdk.McpServerConfig
		if err := json.Unmarshal(en.Config, &cfg); err != nil {
			fmt.Fprintf(stderr, "pi-acp-bridge: %s: invalid config: %v\n", en.Name, err)
			continue
		}
		if err := register(en.Name, cfg); err != nil {
			fmt.Fprintf(stderr, "pi-acp-bridge: %s: register: %v\n", en.Name, err)
		}
	}
}
