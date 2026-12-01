#!/usr/bin/env bash
# install-into-app.sh: put the Worm News service into an installed Sophia.app, the way services/nidra went in.
#
#   publisher/service/install-into-app.sh            show what it would do (builds the service folder, changes nothing)
#   publisher/service/install-into-app.sh --apply    do it: quit Sophia first; reopen it after
#
# APP  the app to patch (default ~/Applications/Sophia.app)
#
# What --apply does: builds the service (build-service.mjs) into a staging folder, keeps any earlier
# Contents/Resources/services/wormnews as ~/.cache/gardend-buildbox/wormnews-service.prev, copies the new one in,
# appends one line to Contents/Resources/BUILD.txt and re-signs the app ad hoc (as `build-app.sh --only` does).
# It touches nothing else in the app, and nothing in the profile: the service stays off until the owner turns it on
# (the Worm News page's "Turn Worm News on", or `gardend service enable wormnews`).
#
# Note: `shell/build-app.sh --only services` rebuilds services/ from vehicle and choreograph alone and drops this
# folder (and services/nidra); run this script again after one.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
APP=${APP:-$HOME/Applications/Sophia.app}
CACHE=${BUILDBOX_HOME:-$HOME/.cache/gardend-buildbox}
APPLY=0
[[ ${1:-} == --apply ]] && APPLY=1
say() { printf 'install-into-app: %s\n' "$*" >&2; }
die() { say "$*"; exit 1; }

[[ -d $APP/Contents/Resources/services ]] || die "no services folder in $APP (is it Sophia.app?)"
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/wormnews-service.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT
node "$HERE/build-service.mjs" "$STAGE/wormnews" >&2
TARGET=$APP/Contents/Resources/services/wormnews
say "built: $(cat "$STAGE/wormnews/.wormnews-service")"
say "would copy it to $TARGET ($(du -sh "$STAGE/wormnews" | cut -f1))"
[[ -e $TARGET ]] && say "an earlier $TARGET would be kept as $CACHE/wormnews-service.prev"
if ((!APPLY)); then
  say "dry run: nothing changed (pass --apply, with Sophia quit)"
  exit 0
fi
pgrep -xq sophia && die "Sophia is running: quit it first (its gardend flushes and stops), then run again"
mkdir -p "$CACHE"
if [[ -e $TARGET ]]; then
  rm -rf "$CACHE/wormnews-service.prev"
  mv "$TARGET" "$CACHE/wormnews-service.prev"
fi
cp -R "$STAGE/wormnews" "$TARGET"
printf 'patched %s: services/wormnews from %s (publisher/service/install-into-app.sh)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(sed 's/^Built by publisher\/service\/build-service.mjs from //; s/\.$//' "$TARGET/.wormnews-service")" >> "$APP/Contents/Resources/BUILD.txt"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || say "could not re-sign $APP"
say "installed. Open Sophia, then turn it on: the Worm News page (/wormnews) or \`gardend service enable wormnews\`."
