#!/usr/bin/env bash
set -euo pipefail
prefix=$(mktemp -d)
trap 'rm -rf "$prefix"' EXIT
archive=$(npm pack --silent | tail -1)
npm install -g --ignore-scripts --no-fund --no-audit --prefix "$prefix" "./$archive"
export TEST_BIN="$prefix/bin/ghpick"
"$TEST_BIN" --version
"$TEST_BIN" --help | grep -q whoami
pnpm exec vitest run
node test/bench.mjs
