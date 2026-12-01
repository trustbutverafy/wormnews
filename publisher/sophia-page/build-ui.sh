#!/usr/bin/env bash
# build-ui.sh: build Sophia's UI with the /wormnews page, keeping the shell extensions the installed UI has
# (/nidra, and /interview when its folder is on this Mac), and with --install patch it into Sophia.app the way
# gardend's `shell/build-app.sh --only ui` does (Cmd-R in the window afterwards).
#
#   publisher/sophia-page/build-ui.sh            build only: $SHRUBBERY/apps/organism/dist-selfhost
#   publisher/sophia-page/build-ui.sh --install  build and patch the installed Sophia.app
#
# SHRUBBERY  a Shrubbery checkout with shell extensions (default ~/dev/shrubbery-wormnews-ui-20261130, a detached
#            worktree at origin/feat/nidra-app-20261103 9831a0ff: the commit the installed UI was built from)
# GARDEN     the gardend checkout whose shell/build-app.sh installs the UI (default ~/dev/sophia/garden)
# INTERVIEW  the /interview extension's folder, if the installed UI has one to keep (unset: none)
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SHRUBBERY=${SHRUBBERY:-$HOME/dev/shrubbery-wormnews-ui-20261130}
GARDEN=${GARDEN:-$HOME/dev/sophia/garden}
INTERVIEW=${INTERVIEW:-}
die() { echo "build-ui: $*" >&2; exit 1; }

[[ -f $SHRUBBERY/apps/organism/scripts/vite-shell-extensions.ts ]] || die "$SHRUBBERY has no shell extensions (use feat/nidra-app-20261103 or later)"
EXTENSIONS="$HERE"
[[ -f $SHRUBBERY/packages/nidra-app/shrubbery-extension.mjs ]] && EXTENSIONS="$SHRUBBERY/packages/nidra-app,$EXTENSIONS"
if [[ -n $INTERVIEW && -f $INTERVIEW/shrubbery-extension.mjs ]]; then
  # The interview route frames a page that its own build script copies into the organism's public/ folder.
  APPDIR=$(cd "$INTERVIEW/../Interview Graph" 2>/dev/null && pwd || true)
  if [[ -n $APPDIR && -f $APPDIR/index.html ]]; then
    rm -rf "$SHRUBBERY/apps/organism/public/interview-graph" && mkdir -p "$SHRUBBERY/apps/organism/public/interview-graph"
    rsync -a --exclude .DS_Store "$APPDIR/" "$SHRUBBERY/apps/organism/public/interview-graph/"
    EXTENSIONS="$EXTENSIONS,$INTERVIEW"
  fi
fi
[[ -z $INTERVIEW ]] && echo "build-ui: INTERVIEW unset: a UI with /interview loses it (set INTERVIEW=<its folder> to keep it)" >&2
echo "build-ui: extensions $EXTENSIONS" >&2
if [[ ${1:-} == --install ]]; then
  SHRUBBERY_EXTENSIONS=$EXTENSIONS "$GARDEN/shell/build-app.sh" --only ui --shrubbery "$SHRUBBERY"
else
  (cd "$SHRUBBERY" && SHRUBBERY_EXTENSIONS=$EXTENSIONS pnpm --silent build:selfhost)
  echo "build-ui: built $SHRUBBERY/apps/organism/dist-selfhost" >&2
fi
