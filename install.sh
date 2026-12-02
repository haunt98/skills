#!/usr/bin/env bash

set -euo pipefail

rm -rf ~/.agents/skills/haunt98
mkdir -p ~/.agents/skills/haunt98
cp -rf ./skills/jira-cli ~/.agents/skills/haunt98/

rm -rf ~/.config/opencode/commands/haunt98-*
mkdir -p ~/.config/opencode/commands
cp -rf ./commands/haunt98-* ~/.config/opencode/commands/

rm -rf ~/.pi/agent/prompts/haunt98-*
mkdir -p ~/.pi/agent/prompts
cp -rf ./commands/haunt98-* ~/.pi/agent/prompts/
