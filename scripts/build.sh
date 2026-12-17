#!/usr/bin/env bash
# Build, run and test phpIDE (macOS, Linux, Git Bash on Windows).
#
#   ./scripts/build.sh          release build -> build/bin/phpide (default)
#   ./scripts/build.sh run      debug build (console logs, web view devtools), then start it
#   ./scripts/build.sh dev      hot-reload development mode (requires the Wails CLI)
#   ./scripts/build.sh test     Go tests and UI tests
#   ./scripts/build.sh clean    remove build output and generated files
set -euo pipefail

cmd="${1:-build}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ui="$root/ui"
bin="$root/build/bin"

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) exe=".exe"; windows=1 ;;
  *) exe=""; windows=0 ;;
esac

step() { printf '\033[36m==> %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "$1 not found. $2" >&2; exit 1; }; }

version() {
  if [[ -n "${PHPIDE_VERSION:-}" ]]; then echo "$PHPIDE_VERSION"; return; fi
  if [[ -d "$root/.git" ]] && command -v git >/dev/null 2>&1; then
    git -C "$root" describe --tags --always --dirty 2>/dev/null && return
  fi
  echo "0.0.0-dev"
}

ui_deps() {
  need node "Install Node.js 20+ from https://nodejs.org"
  if [[ ! -d "$ui/node_modules" ]]; then
    step "Installing UI dependencies"
    npm ci --prefix "$ui"
  fi
}

build_ui() {
  ui_deps
  step "Building UI"
  npm run build --prefix "$ui"
}

# build_go [debug]  -> prints the output path on the last line
build_go() {
  need go "Install Go from https://go.dev/dl/"
  mkdir -p "$bin"
  local v tags out ldflags
  v="$(version)"
  ldflags="-X phpide/internal/app.Version=$v"
  if [[ "${1:-}" == "debug" ]]; then
    tags="desktop,production,debug"
    out="$bin/phpide-debug$exe"
  else
    tags="desktop,production"
    out="$bin/phpide$exe"
    ldflags+=" -s -w"
    [[ $windows == 1 ]] && ldflags+=" -H windowsgui"
  fi
  step "Building Go ($tags, version $v)" >&2
  (cd "$root" && go build -tags "$tags" -ldflags "$ldflags" -o "$out" .)
  printf '\033[32m    %s\033[0m\n' "$out" >&2
  echo "$out"
}

case "$cmd" in
  build)
    build_ui
    build_go >/dev/null
    ;;
  run)
    build_ui
    out="$(build_go debug)"
    step "Starting phpIDE (close the window to stop)"
    "$out"
    ;;
  dev)
    need wails "Install it with: go install github.com/wailsapp/wails/v2/cmd/wails@latest"
    step "Starting wails dev"
    cd "$root" && wails dev
    ;;
  test)
    ui_deps
    step "UI tests"
    npm test --prefix "$ui"
    step "Go tests"
    (cd "$root" && go test ./...)
    ;;
  clean)
    step "Cleaning"
    rm -rf "$bin" "$ui/public/icons/material" "$ui/src/theme/icons/material.generated.json" \
      "$ui/node_modules/.cache/phpide-icons.stamp"
    find "$ui/dist" -mindepth 1 ! -name .gitkeep -exec rm -rf {} +
    ;;
  *)
    echo "usage: $0 [build|run|dev|test|clean]" >&2
    exit 2
    ;;
esac
