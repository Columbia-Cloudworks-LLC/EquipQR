#!/usr/bin/env bash
# Retry transport failures using the same reviewed dependency graph.
set -euo pipefail

check_inputs() {
  if ! git diff --quiet HEAD -- package.json package-lock.json; then
    echo 'Dependency inputs differ from the checked-out commit.' >&2
    exit 1
  fi
}

check_inputs
for attempt in 1 2 3; do
  echo "Locked npm install ($attempt/3)"
  status=0
  npm ci --prefer-offline --no-audit "$@" || status=$?
  check_inputs
  if (( status == 0 || attempt == 3 )); then
    exit "$status"
  fi
  sleep "$((attempt * 15))"
done
