#!/usr/bin/env bash
set -euo pipefail

# HeartReverie container build & run script
# Builds both base and plugins images, then runs the plugins container.
# Needs podman and bun on a Linux host.

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)"
PROJECT_DIR="$SCRIPT_DIR/.."
PLUGINS_DIR="$SCRIPT_DIR/../../HeartReverie_Plugins"

BASE_IMAGE="heartreverie:latest"
PLUGINS_IMAGE="heartreverie-plugins:latest"
CONTAINER_NAME="heartreverie"
PORT="${PORT:-8080}"

if ! command -v bun >/dev/null 2>&1; then
  echo "❌ bun is required but was not found in PATH" >&2
  exit 1
fi

echo "=== Building base image: $BASE_IMAGE ==="
podman build --jobs 0 -t "$BASE_IMAGE" "$PROJECT_DIR"

echo ""
echo "=== Building plugins image: $PLUGINS_IMAGE ==="
podman build --jobs 0 --build-arg BASE_IMAGE="$BASE_IMAGE" -t "$PLUGINS_IMAGE" "$PLUGINS_DIR"

# The plugin checkout is mounted over /app/external-plugins and hides the
# packages of the plugins image, so the checkout needs its own.
echo ""
echo "=== Installing plugin packages: $PLUGINS_DIR ==="
(cd "$PLUGINS_DIR" && bun install --frozen-lockfile)

# The other paths in .env may point below playground/, which works in both
# places. An absolute path of the host does not exist in the container, so the
# default of the container replaces it. This runs before the old container is
# removed, because it fails without .env, and after the builds, whose output
# would hide the notices.
echo ""
echo "=== Checking the paths in .env ==="
CONTAINER_PATHS=()
prompt_remapped=0
for entry in \
  THEME_DIR=/app/themes \
  PROMPT_FILE=/app/playground/_prompts/system.md \
  LOG_FILE=/app/playground/_logs/audit.jsonl \
  LLM_LOG_FILE=/app/playground/_logs/llm.jsonl; do
  name="${entry%%=*}"
  # The last value counts, as for podman. The server on the host ignores the
  # quotes and the spaces, so a path that has them is in use there.
  value="$(sed -nE "s/^[[:space:]]*$name=[[:space:]]*[\"'\`]?/=/p" "$PROJECT_DIR/.env" | tail -n 1)"
  value="${value#=}"
  if [[ "$value" == /* && "$value" != /app/* && "$value" != /dev/* ]]; then
    echo "⚠️ The container uses $entry, because the path in .env belongs to the host"
    CONTAINER_PATHS+=(-e "$entry")
    if [[ $name == PROMPT_FILE ]]; then
      prompt_remapped=1
    fi
  fi
done

echo ""
echo "=== Stopping existing container ==="
podman rm -f "$CONTAINER_NAME" 2>/dev/null || true

echo ""
echo "=== Running container: $CONTAINER_NAME ==="
# --userns=keep-id maps container UID 1000 (appuser) to host UID 1000 so the
# bind-mounted plugin directories (owned by the host user) are read/write
# accessible to the container process. Without this, rootless podman maps
# host UID 1000 to container UID 0, leaving appuser unable to write.
# The :z label option lets SELinux relabel the host directories with a shared
# container context (use :Z for a private label if no other container needs them).
# The paths and the port in .env are meant for the host, so the values of the
# container follow --env-file and win.
podman run -d \
  --name "$CONTAINER_NAME" \
  -p "${PORT}:8080" \
  --userns=keep-id \
  --env-file "$PROJECT_DIR/.env" \
  -e PORT=8080 \
  -e PLAYGROUND_DIR=/app/playground \
  -e READER_DIR=/app/reader-dist \
  -e PLUGIN_DIR=/app/external-plugins \
  -e HEARTREVERIE_PROMPT_REMAPPED="$prompt_remapped" \
  "${CONTAINER_PATHS[@]}" \
  -v "$PROJECT_DIR/playground:/app/playground:z" \
  -v "$PROJECT_DIR/plugins:/app/plugins:z" \
  -v "$PLUGINS_DIR:/app/external-plugins:z" \
  "$PLUGINS_IMAGE"

echo ""
echo "=== Waiting for server startup ==="
sleep 3
podman logs "$CONTAINER_NAME" 2>&1 | grep -E "Plugins loaded|listening"

echo ""
echo "✅ Container '$CONTAINER_NAME' running on http://localhost:${PORT}"
