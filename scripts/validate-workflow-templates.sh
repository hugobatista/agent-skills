#!/usr/bin/env bash
set -euo pipefail

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

git init -q "$tmp"
mkdir -p "$tmp/.github/workflows"

while IFS= read -r file; do
  if grep -qE '^on:' "$file" && grep -qE '^jobs:' "$file"; then
    skill="$(basename "$(dirname "$(dirname "$file")")")"
    name="$(basename "$file" .tmpl)"
    case "$name" in
      *.yml|*.yaml) ;;
      *) name="${name}.yml" ;;
    esac
    cp "$file" "$tmp/.github/workflows/${skill}-${name}"
  fi
done < <(find skills -path '*/assets/*.tmpl' -type f | sort)

mapfile -t rendered < <(
  find "$tmp/.github/workflows" -maxdepth 1 -name '*.yml' -type f | sort
)
if [ "${#rendered[@]}" -eq 0 ]; then
  echo "No workflow templates found" >&2
  exit 1
fi

mapfile -t repo_workflows < <(
  find .github/workflows -maxdepth 1 -name '*.yml' -type f | sort
)

actionlint -no-color "${rendered[@]}"
actionlint -no-color "${repo_workflows[@]}"

python3 scripts/check-workflow-injection.py \
  "${rendered[@]}" "${repo_workflows[@]}"
