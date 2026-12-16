#!/usr/bin/env bash
# wait-for-pages-build.sh — wait for GitHub Pages to finish building a pushed commit, and fail if that build fails.
#
# The deploy job pushes the built site to rmoff/rmoff.github.io, and GitHub Pages then builds and publishes it in
# that repo ("pages-build-deployment"). If that second build fails, the live site quietly stays on the old version
# while the deploy job here still shows success (two such failures on 9 Nov 2026). Running this as the deploy's last
# step makes a failed Pages build fail the deploy job, so GitHub's usual failed-workflow email covers it.
#
# Usage: wait-for-pages-build.sh <owner/repo> <commit-sha>
# Env:   GH_TOKEN (optional) for the API. The repo is public, so if the token is refused it retries without one.
#        WAIT_START_S (default 600): how long to wait for the Pages run to appear.
#        WAIT_TOTAL_S (default 1800): how long to wait in all.  POLL_S (default 30): pause between API calls
#        (30 s keeps a full wait inside GitHub's 60-an-hour limit for calls without a token).
# Exit:  0 Pages build succeeded; 1 it failed, was cancelled, never started or didn't finish in time; 2 usage.
set -euo pipefail

repo="${1:-}"; sha="${2:-}"
if [[ -z "$repo" || ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: $0 <owner/repo> <40-char commit sha>" >&2; exit 2
fi
start_s="${WAIT_START_S:-600}"; total_s="${WAIT_TOTAL_S:-1800}"; poll_s="${POLL_S:-30}"
api="https://api.github.com/repos/${repo}/actions/runs?head_sha=${sha}&per_page=20"
use_token="${GH_TOKEN:+yes}"

out="$(mktemp)"; trap 'rm -f "$out"' EXIT

# Writes the API's JSON to $out; returns non-zero on a network or HTTP error. Called directly (not in a
# subshell) so that dropping a refused token sticks for later polls.
fetch_runs() {
  local code
  local -a auth=()
  [[ "$use_token" == yes ]] && auth=(-H "Authorization: Bearer ${GH_TOKEN}")
  code="$(curl -sS --connect-timeout 10 --max-time 30 -o "$out" -w '%{http_code}' "${auth[@]}" \
          -H 'Accept: application/vnd.github+json' -A 'rmoff-blog-deploy-check' "$api")" || return 1
  if [[ "$use_token" == yes && "$code" =~ ^(401|403|404)$ ]]; then
    echo "API refused the token (HTTP $code); continuing without it (public repo)." >&2
    use_token=no
    fetch_runs; return
  fi
  [[ "$code" == 200 ]] || { echo "API answered HTTP $code" >&2; return 1; }
}

echo "Waiting for the GitHub Pages build of ${repo}@${sha:0:8}..."
t0=$SECONDS
while :; do
  elapsed=$(( SECONDS - t0 ))
  if fetch_runs; then
    # Newest Pages run for this commit, if any. Matched on its fixed path: the API's display name is
    # "pages build and deployment", while `gh run list` shows "pages-build-deployment".
    run="$(jq -c '[.workflow_runs[] | select(.path == "dynamic/pages/pages-build-deployment")] | sort_by(.created_at) | last // empty' "$out")"
    if [[ -n "$run" ]]; then
      status="$(jq -r .status <<<"$run")"; conclusion="$(jq -r '.conclusion // ""' <<<"$run")"; url="$(jq -r .html_url <<<"$run")"
      if [[ "$status" == completed ]]; then
        if [[ "$conclusion" == success ]]; then
          echo "GitHub Pages build succeeded after ${elapsed}s: $url"; exit 0
        fi
        echo "::error title=GitHub Pages build ${conclusion}::The site was pushed but GitHub Pages did not publish it (${conclusion}). The live site is still on the previous version. See $url"
        exit 1
      fi
      echo "  ${elapsed}s: Pages build ${status}"
    elif (( elapsed >= start_s )); then
      echo "::error title=GitHub Pages build never started::No pages-build-deployment run for ${sha:0:8} after ${start_s}s. The live site may not have been updated."
      exit 1
    else
      echo "  ${elapsed}s: no Pages build yet"
    fi
  else
    echo "  ${elapsed}s: could not read the Actions API, will retry"
  fi
  if (( elapsed >= total_s )); then
    echo "::error title=GitHub Pages build still running::Gave up after ${total_s}s waiting for the Pages build of ${sha:0:8}."
    exit 1
  fi
  sleep "$poll_s"
done
