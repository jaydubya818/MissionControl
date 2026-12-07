#!/bin/zsh
# Scheduled wrapper for convex-usage-monitor.mjs (launchd every 6 h).
# Logs every run; on a new alert, posts one comment to the usage tracking issue so the owner is told once.
set -u
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
REPO_DIR="${MC_REPO_DIR:-$HOME/MissionControl}"
SCRIPT="${MC_USAGE_MONITOR:-$REPO_DIR/scripts/ops/convex-usage-monitor.mjs}"
ISSUE="${MC_USAGE_ISSUE:-262}"
LOG="$HOME/Library/Logs/convex-usage-monitor.log"
OUT=$(node "$SCRIPT" 2>&1)
CODE=$?
{ echo "=== $(date -u +%FT%TZ) exit=$CODE"; echo "$OUT"; } >> "$LOG"
if [ "$CODE" -eq 2 ]; then
  BODY=$(printf '**Convex usage alert** (automated, %s)\n\n```\n%s\n```\n' "$(date -u +%FT%TZ)" "$OUT")
  gh issue comment "$ISSUE" --repo jaydubya818/MissionControl --body "$BODY" >> "$LOG" 2>&1 || true
fi
exit 0
