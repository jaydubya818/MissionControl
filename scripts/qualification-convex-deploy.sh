#!/usr/bin/env bash
# The only supported way to push functions/schema to the shared qualification deployment (adept-goldfish-756).
# Guards: integration branch only, clean tree, HEAD already pushed, single deployer (lock), records the deploy.
set -euo pipefail
DEPLOYMENT="dev:adept-goldfish-756"
ROOT="${MC_QUALIFICATION_HOME:-$HOME/.mission-control/qualification-20261128}"
LOCK="$ROOT/convex-deploy.lock"
branch="$(git rev-parse --abbrev-ref HEAD)"
head="$(git rev-parse HEAD)"
case "$branch" in integration/qualification-*) ;; *)
  echo "refused: $branch is not an integration/qualification-* branch. Develop against a local Convex deployment; merge here to deploy." >&2; exit 2;; esac
[ -z "$(git status --porcelain)" ] || { echo "refused: working tree is not clean." >&2; exit 2; }
git fetch -q origin "$branch"
[ "$(git rev-parse "origin/$branch")" = "$head" ] || { echo "refused: HEAD is not pushed to origin/$branch." >&2; exit 2; }
mkdir -p "$ROOT"
# One owner: only the recorded deployment owner (MC_DEPLOY_SESSION) may deploy. See qualification-ownership.mjs.
node "$(dirname "$0")/qualification-ownership.mjs" assert-owner || exit 3
# Never deploy a revision that does not contain what is already live (a divergent branch removes its functions/indexes).
last="$(tail -1 "$ROOT/deploy-history.log" 2>/dev/null | awk '{print $3}')"
if [ -n "$last" ] && git cat-file -e "$last^{commit}" 2>/dev/null && ! git merge-base --is-ancestor "$last" "$head"; then
  echo "refused: HEAD does not contain the live revision $last." >&2; exit 2; fi
if ! mkdir "$LOCK" 2>/dev/null; then echo "refused: another deploy holds $LOCK ($(cat "$LOCK/owner" 2>/dev/null))." >&2; exit 3; fi
trap 'rm -rf "$LOCK"' EXIT
echo "$USER $branch $head $(date -u +%FT%TZ)" > "$LOCK/owner"
npx tsc --noEmit -p convex
CONVEX_DEPLOYMENT="$DEPLOYMENT" NODE_ENV= npx convex dev --once
echo "$(date -u +%FT%TZ) $branch $head" >> "$ROOT/deploy-history.log"
node "$(dirname "$0")/qualification-ownership.mjs" heartbeat
echo "deployed $head to $DEPLOYMENT"
