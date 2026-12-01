#!/bin/bash
S="$(cd "$(dirname "$0")" && pwd)"
A="$(dirname "$S")"
pgrep -f "http.server 8099" >/dev/null || { cd "$A" && setsid python3 -m http.server 8099 --bind 127.0.0.1 >/dev/null 2>&1 & }
for s in csempeszerver overpassserver nemaszerver osrmszerver naviterszerver; do
  pgrep -f "$s.mjs" >/dev/null || { cd "$S" && setsid node "$s.mjs" >"$s.log" 2>&1 & }
done
sleep 2
for p in 8099 8097 8096 8093 8098 8092; do printf "%s:%s " "$p" "$(curl -s -o /dev/null -m 2 -w '%{http_code}' http://127.0.0.1:$p/ || echo x)"; done; echo
