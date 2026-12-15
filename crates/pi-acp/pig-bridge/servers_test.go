package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	sdk "github.com/Pi-in-Go/PiG/extensions/sdk"
)

func writeFile(t *testing.T, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "servers.json")
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestReadServersDeletesFile(t *testing.T) {
	p := writeFile(t, `[{"name":"docs","config":{"command":"x","args":["a"]}}]`)
	entries, err := readServers(p)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name != "docs" {
		t.Fatalf("entries = %+v", entries)
	}
	if _, err := os.Stat(p); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("file still exists: %v", err)
	}
}

func TestReadServersMalformedJSON(t *testing.T) {
	p := writeFile(t, "not json")
	if _, err := readServers(p); err == nil {
		t.Fatal("expected error")
	}
	if _, err := os.Stat(p); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("file still exists: %v", err)
	}
}

func TestReadServersMissingFile(t *testing.T) {
	if _, err := readServers(filepath.Join(t.TempDir(), "nope.json")); err == nil {
		t.Fatal("expected error")
	}
}

func TestRegisterAllSkipsMalformedEntry(t *testing.T) {
	p := writeFile(t, `[{"name":"docs","config":{"command":"x"}},{"name":"bad","config":5}]`)
	entries, err := readServers(p)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	var stderr bytes.Buffer
	registerAll(entries, func(n string, _ sdk.McpServerConfig) error {
		got = append(got, n)
		return nil
	}, &stderr)
	if len(got) != 1 || got[0] != "docs" {
		t.Fatalf("registered = %v", got)
	}
	if !strings.Contains(stderr.String(), "pi-acp-bridge: bad") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRegisterReportsRejectedEntry(t *testing.T) {
	entries := []entry{
		{Name: "a.b", Config: []byte(`{"command":"x"}`)},
		{Name: "c", Config: []byte(`{"command":"y"}`)},
	}
	var got []string
	var stderr bytes.Buffer
	registerAll(entries, func(n string, _ sdk.McpServerConfig) error {
		if n == "a.b" {
			return errors.New("invalid name")
		}
		got = append(got, n)
		return nil
	}, &stderr)
	if len(got) != 1 || got[0] != "c" {
		t.Fatalf("registered = %v", got)
	}
	if !strings.Contains(stderr.String(), "a.b") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}
