#!/usr/bin/env bash
# Fails if any pattern in PRIVATE_NAMES appears anywhere in the repo, or if
# something couldn't be checked. Tests: test/private-names.test.js
#
# PRIVATE_NAMES holds one pattern per line (extended regular expressions,
# matched without regard to case). The patterns live only in that variable,
# set from a CI secret or your own shell, never in this repo, which is public.
#
# Checked: the contents and paths of every file git tracks or would track
# (anything not ignored), and the messages of new commits only (see "Commit
# messages" below). Commits up to the floor named in scripts/private-names-floor,
# if that file exists, are skipped too.
#
# Output says where a match is, never what matched: CI logs of a public repo
# are public too.
#
#   PRIVATE_NAMES="$(cat ~/private-names.txt)" scripts/check-private-names.sh

set -euo pipefail

if [[ -z "${PRIVATE_NAMES:-}" || -z "${PRIVATE_NAMES//[[:space:]]/}" ]]; then
  echo "check-private-names: PRIVATE_NAMES is empty or not set, so there is nothing to check against." >&2
  echo "Set it to the names to keep out of this repo, one per line (in CI, the PRIVATE_NAMES repository secret)." >&2
  exit 2
fi

cd "$(git rev-parse --show-toplevel)"

patterns="$(mktemp)"
trap 'rm -f "$patterns"' EXIT
# Trim each line, drop blank lines and Windows line endings.
printf '%s\n' "$PRIVATE_NAMES" | sed -e 's/\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$' > "$patterns" || true
count="$(wc -l < "$patterns" | tr -d ' ')"

# A bad pattern makes grep exit 2, which the checks below would read as "no
# match" and pass silently; catch it here. (grep's message is hidden because
# it can quote the pattern.)
status=0
grep -E -i -q -f "$patterns" /dev/null 2>/dev/null || status=$?
if [[ $status -eq 2 ]]; then
  echo "check-private-names: a pattern in PRIVATE_NAMES is not a valid extended regular expression." >&2
  exit 2
fi

found=0
report() {
  echo "  $1"
  found=$((found + 1))
}

echo "check-private-names: checking against $count pattern(s)"

# matches: whether the text on stdin has a private name. grep reads all of it:
# with -q it stops at the first match, the program before it fails for that,
# and pipefail would turn the match into "no match".
matches() { grep -E -i -a -f "$patterns" > /dev/null; }

# lines_in <file>: the numbers of the lines that match. -I skips binary files.
# The second grep takes the file as bytes, as the first one also skips a line
# that isn't valid in the present character set. cut takes bytes too: on macOS it
# stops at such a line.
lines_in() {
  local how status
  for how in "${LC_ALL:-${LC_CTYPE:-${LANG:-C}}}" C; do
    status=0
    LC_ALL=$how grep -E -i -n -I -f "$patterns" -- "$1" 2> /dev/null || status=$?
    [[ $status -lt 2 ]] || return 2
  done | LC_ALL=C cut -d: -f1 | sort -nu | paste -sd, -
}

# File paths and contents.
unread=0
while IFS= read -r -d '' file; do
  [[ -f "$file" || -L "$file" ]] || continue
  if printf '%s\n' "$file" | matches; then
    report "a file path matches (path not shown)"
    continue # printing its line numbers would print the path
  fi
  if [[ -L "$file" ]]; then # git keeps where it points, not what is there
    if readlink -- "$file" | matches; then report "$file: where the link points"; fi
    continue
  fi
  # Only the line numbers leave lines_in; the matching text is never printed.
  if ! lines="$(lines_in "$file")"; then
    echo "  $file: can't be read" >&2
    unread=$((unread + 1))
    continue
  fi
  if [[ -n "$lines" ]]; then
    report "$file: line(s) $lines"
  fi
done < <(git ls-files -z --cached --others --exclude-standard)

# Commit messages: only the new ones. A message can't be changed once it's
# published, so a name that slipped through earlier would otherwise fail every
# later run. "New" means:
#   - PRIVATE_NAMES_SINCE set (CI does this): commits after that commit, e.g.
#     the PR's base or the push's "before" commit
#   - otherwise, commits not yet on the default branch (origin/HEAD)
#   - PRIVATE_NAMES_ALL=1, or no origin/HEAD: every commit
range=(HEAD)
if [[ "${PRIVATE_NAMES_ALL:-}" != "1" ]]; then
  if [[ -n "${PRIVATE_NAMES_SINCE:-}" ]]; then
    if ! git rev-parse -q --verify "${PRIVATE_NAMES_SINCE}^{commit}" > /dev/null; then
      echo "check-private-names: PRIVATE_NAMES_SINCE (${PRIVATE_NAMES_SINCE:0:12}) isn't a commit in this clone." >&2
      exit 2
    fi
    range+=("^$PRIVATE_NAMES_SINCE")
    echo "check-private-names: commit messages after ${PRIVATE_NAMES_SINCE:0:12} are checked"
  elif base="$(git merge-base HEAD origin/HEAD 2>/dev/null)"; then
    range+=("^$base")
    echo "check-private-names: commit messages not yet on origin/HEAD are checked"
  fi
fi
floor_file="scripts/private-names-floor"
if [[ -f "$floor_file" ]]; then
  floor="$(grep -v '^#' "$floor_file" | tr -d '[:space:]')"
  if ! git rev-parse -q --verify "${floor}^{commit}" > /dev/null || ! git merge-base --is-ancestor "$floor" HEAD 2>/dev/null; then
    echo "check-private-names: the floor commit in $floor_file isn't in this branch's history (a shallow clone, or history was rewritten)." >&2
    exit 2
  fi
  range+=("^$floor")
  echo "check-private-names: commit messages up to ${floor:0:12} are skipped (see $floor_file)"
fi
if git rev-parse -q --verify HEAD > /dev/null; then
  while IFS= read -r sha; do
    if git log -1 --format=%B "$sha" | matches; then
      report "commit ${sha:0:12}: message"
    fi
  done < <(git rev-list "${range[@]}")
fi

if [[ $found -gt 0 ]]; then
  echo "check-private-names: $found place(s) contain a private name. Remove them before pushing." >&2
  exit 1
fi
if [[ $unread -gt 0 ]]; then
  echo "check-private-names: $unread file(s) couldn't be read, so they weren't checked." >&2
  exit 2
fi
echo "check-private-names: no private names found"
