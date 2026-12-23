#!/bin/bash
# Land your committed branch on local main: rebase, typecheck, build, fast-forward. Run from your worktree. Never pushes.
set -e
B=$(git branch --show-current); [ "$B" != main ] || { echo "run from your own worktree"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "commit your changes first"; exit 1; }
exec 9>/tmp/ss-land.lock; flock 9
git rebase main || { echo "conflict: fix it (you should only touch files you own), git rebase --continue, rerun"; exit 1; }
npm run -s typecheck && npm run -s build >/dev/null
git -C /home/claude/shaolin-soccer merge --ff-only "$B" && echo "landed $B on main: $(git log --oneline -1)"
