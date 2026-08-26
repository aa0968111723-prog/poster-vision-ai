#!/bin/sh
# Restart contract for the App Builder preview. Idempotent and non-blocking.
set -eu
cd /workspace

if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
  exit 0
fi

if [ -f /workspace/engine/generate_fixtures.py ] && [ ! -f /workspace/public/samples/demo-event.png ]; then
  python3 /workspace/engine/generate_fixtures.py >/tmp/pva-fixtures.log 2>&1 || true
fi

npm run dev >/tmp/pva-dev.log 2>&1 &
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
    exit 0
  fi
  sleep 0.5
done
exit 0
