#!/bin/bash
# Expose the local FAMILIAR pool publicly via a Cloudflare quick tunnel.
# Writes the public URL to .world-public-url so the app bakes it into agent prompts,
# and (best-effort) syncs the GitHub Pages build to the new URL automatically.
cd "$(dirname "$0")/.."

cleanup() { rm -f .world-public-url; echo "tunnel closed — public URL removed"; }
trap cleanup EXIT

cloudflared tunnel --url http://localhost:5199 2>&1 | while IFS= read -r line; do
  echo "$line"
  u=$(echo "$line" | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1)
  if [ -n "$u" ] && [ "$(cat .world-public-url 2>/dev/null)" != "$u" ]; then
    echo "$u" > .world-public-url
    echo ""
    echo "  ✦ FAMILIAR POOL is public: $u"
    echo "    (agent prompts copied from the app now use this address)"
    echo ""
    # keep the GitHub Pages frontend pointed at the live tunnel (best-effort)
    if command -v gh > /dev/null 2>&1; then
      (
        gh variable set POOL_API_URL --repo boogaav/familiar --body "$u" \
          && gh workflow run pages.yml --repo boogaav/familiar \
          && echo "  ✦ Pages redeploy triggered with the new pool URL"
      ) 2>/dev/null &
    fi
  fi
done
