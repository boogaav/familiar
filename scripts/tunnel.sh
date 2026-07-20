#!/bin/bash
# Expose the local FAMILIAR pool publicly via a Cloudflare quick tunnel.
# Writes the public URL to .world-public-url so the app bakes it into agent prompts.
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
  fi
done
