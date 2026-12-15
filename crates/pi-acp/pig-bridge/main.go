// Command pi-acp-pig-bridge is a PiG extension that registers the MCP servers
// pi-acp hands over through PI_ACP_MCP_SERVERS_FILE.
package main

import (
	"fmt"
	"os"

	sdk "github.com/Pi-in-Go/PiG/extensions/sdk"
)

func main() {
	ext := sdk.New("pi-acp-pig-bridge")
	if path := os.Getenv("PI_ACP_MCP_SERVERS_FILE"); path != "" {
		entries, err := readServers(path)
		if err != nil {
			fmt.Fprintln(os.Stderr, "pi-acp-bridge:", err)
		}
		registerAll(entries, ext.RegisterMcpServer, os.Stderr)
	}
	if err := ext.Run(); err != nil {
		fmt.Fprintln(os.Stderr, "pi-acp-bridge:", err)
		os.Exit(1)
	}
}
