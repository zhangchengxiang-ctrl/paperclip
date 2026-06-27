#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
default_repo_root="$(cd "$script_dir/.." && pwd)"
repo_root="${PAPERCLIP_AUTO_MERGE_REPO:-$default_repo_root}"
tracking_branch="${PAPERCLIP_AUTO_MERGE_TRACKING_BRANCH:-master}"
target_branch="${PAPERCLIP_AUTO_MERGE_TARGET:-local/main}"
upstream_remote="${PAPERCLIP_AUTO_MERGE_REMOTE:-upstream}"
upstream_branch="${PAPERCLIP_AUTO_MERGE_UPSTREAM:-master}"
fork_remote="${PAPERCLIP_AUTO_MERGE_FORK_REMOTE:-fork}"
push_fork="${PAPERCLIP_AUTO_MERGE_PUSH_FORK:-true}"
log_file="${PAPERCLIP_AUTO_MERGE_LOG:-$repo_root/.git/paperclip-auto-merge.log}"
lock_file="${PAPERCLIP_AUTO_MERGE_LOCK:-$repo_root/.git/paperclip-auto-merge.lock}"

log() {
  printf '[%s] %s\n' "$(date -Is)" "$*" | tee -a "$log_file"
}

cd "$repo_root"

exec 9>"$lock_file"
if ! flock -n 9; then
  log "Another auto-merge is already running; skipping."
  exit 0
fi

if [ ! -d .git ]; then
  log "Repository root is not a git checkout: $repo_root"
  exit 1
fi

git_dir="$(git rev-parse --git-dir)"
if [ -d "$git_dir/rebase-merge" ] || [ -d "$git_dir/rebase-apply" ] || [ -f "$git_dir/MERGE_HEAD" ]; then
  log "Repository has an in-progress merge or rebase; skipping."
  exit 1
fi

if ! git rev-parse --verify --quiet "$tracking_branch" >/dev/null; then
  log "Tracking branch does not exist locally: $tracking_branch"
  exit 1
fi

if ! git rev-parse --verify --quiet "$target_branch" >/dev/null; then
  log "Target branch does not exist locally: $target_branch"
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  log "Working tree has uncommitted changes; skipping."
  exit 1
fi

log "Fetching $upstream_remote/$upstream_branch."
git fetch "$upstream_remote" "$upstream_branch" --prune

log "Updating $tracking_branch to $upstream_remote/$upstream_branch with fast-forward only."
git checkout "$tracking_branch"
git merge --ff-only "$upstream_remote/$upstream_branch"

log "Checking out $target_branch."
git checkout "$target_branch"

if git merge --no-edit "$tracking_branch"; then
  log "Merged $tracking_branch into $target_branch successfully."
else
  log "Merge failed; aborting merge to keep the working tree clean."
  git merge --abort || true
  exit 1
fi

if [ "$push_fork" = "true" ] && git remote get-url "$fork_remote" >/dev/null 2>&1; then
  log "Pushing $target_branch to $fork_remote."
  git push "$fork_remote" "$target_branch"
else
  log "Skipping fork push (push disabled or remote missing: $fork_remote)."
fi
