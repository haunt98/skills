#!/usr/bin/env bash

set -euo pipefail

rm -rf ~/.agents/skills/haunt98
mkdir -p ~/.agents/skills/haunt98
cp -rf ./skills/* ~/.agents/skills/haunt98/
