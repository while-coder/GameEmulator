#!/usr/bin/env bash
set -euo pipefail

log_file=$(mktemp)
trap 'rm -f "$log_file"' EXIT

for attempt in 1 2 3; do
  if pnpm run android:build --apk --aab 2>&1 | tee "$log_file"; then
    exit 0
  else
    statuses=("${PIPESTATUS[@]}")
  fi

  if (( statuses[1] != 0 )); then
    exit "${statuses[1]}"
  fi
  if (( attempt == 3 )) || ! grep -Fq 'Received status code 429 from server' "$log_file"; then
    exit "${statuses[0]}"
  fi

  delay=$((30 * attempt))
  echo "::warning::Gradle dependency download was rate limited (HTTP 429). Retrying in ${delay}s."
  sleep "$delay"
done
