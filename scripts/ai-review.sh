#!/bin/bash
# Runs the review over <work folder> (changed.txt, change.diff, checks.md,
# plugin/) and writes <out>. The author's files are only read: no commands,
# no web, no MCP servers, and none of their CLAUDE.md, settings, hooks or
# skills.
set -euo pipefail
work=$1 out=$2
here=$(cd "$(dirname "$0")" && pwd)
raw=$(mktemp)
node "$here/ai-input.mjs" "$work"
cd "$work"
claude --print --safe-mode --restricted --strict-mcp-config --disable-slash-commands \
  --no-session-persistence --permission-mode dontAsk --tools "Read,Grep,Glob" \
  --model "${AI_MODEL:-opus}" --output-format json --json-schema "$(cat "$here/ai-schema.json")" \
  "$(cat "$here/ai-prompt.md")" < /dev/null > "$raw"
node "$here/ai-output.mjs" "$raw" "$out"
