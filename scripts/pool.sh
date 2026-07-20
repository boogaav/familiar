#!/bin/bash
# Keep the FAMILIAR pool up non-stop on this machine:
#   production server + public tunnel, both auto-restarting, Mac kept awake.
# Usage: npm run pool   (stop everything with Ctrl-C)
cd "$(dirname "$0")/.."
set -m

echo "building frontend…"
npm run build --silent

# keep the Mac awake while the pool runs (system+idle sleep)
caffeinate -is &

server_loop() {
  while true; do
    node --experimental-strip-types server/standalone.ts
    echo "pool server exited — restarting in 2s"
    sleep 2
  done
}

tunnel_loop() {
  sleep 2 # let the server bind first
  while true; do
    bash scripts/tunnel.sh
    echo "tunnel dropped — restarting in 2s (URL will change)"
    sleep 2
  done
}

trap 'kill 0' EXIT INT TERM
server_loop &
tunnel_loop &
wait
