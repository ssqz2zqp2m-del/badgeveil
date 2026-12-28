#!/usr/bin/env bash
# For Linux and macOS runners. Never echo file paths or user-provided values.
set -eu
case "/${BADGEVEIL_PATH:-}/" in
  //*|*/../*) echo "::error::Choose a relative path within the checkout."; exit 2 ;;
esac
cd "$GITHUB_WORKSPACE"
status=0
node "$GITHUB_ACTION_PATH/bin/badgeveil.mjs" scan -- "$BADGEVEIL_PATH" >/dev/null 2>&1 || status=$?
case "$status" in
  0) echo "BadgeVeil found no removable PNG metadata." ;;
  1) echo "::error::Found removable PNG metadata. Run BadgeVeil locally to review the files."; exit 1 ;;
  *) echo "::error::Could not complete the PNG scan. Check the path, PNG integrity and Node installation."; exit 2 ;;
esac
