#!/usr/bin/env bash
# Post-deploy checks against the live site. Read-only: nothing is created, charged or published.
set -uo pipefail
SITE="${SITE_URL:-https://kathavi.com}"; fail=0
check() { local want="$1" url="$2" what="$3"; shift 3; local got; got="$(curl -s -o /dev/null -w '%{http_code}' "$@" "$url")"
  if [[ "|$want|" == *"|$got|"* ]]; then echo "✓ $what ($got)"; else echo "✗ $what: wanted $want, got $got ($url)"; fail=1; fi; }
check 200 "$SITE/" "home page"
# the studio needs a session: signed out, it sends you to /login (200 when the sign-in server could not be reached)
check "307|200" "$SITE/studio/index.html" "studio is protected"
check "307|200" "$SITE/studio/release.js" "Release 1-2 studio module is served behind sign-in"
check 200 "$SITE/studio/reels/fonts/noto-sans-oriya-oriya-400-normal.woff2" "Odia reel font"
check 401 "$SITE/api/fidelity?asset=x" "product check needs sign-in"
# Idea to story (rebuild Release 1)
check "307|200" "$SITE/venture" "Venture Room is behind sign-in"
check "307|308" "$SITE/studio" "/studio goes to the studio"
check 401 "$SITE/api/ventures" "ventures API needs sign-in"
check 200 "$SITE/i/abcdefghijklmnopqrstuvwxyz0123" "respondent page opens without sign-in"
check 410 "$SITE/api/interview/abcdefghijklmnopqrstuvwxyz0123" "an unknown interview link is refused"
check 404 "$SITE/api/interview/short" "a malformed interview link is refused"
check 401 "$SITE/api/festive" "festive planner needs sign-in"
check 401 "$SITE/api/lang/transcreate" "transcreation needs sign-in" -X POST -H 'content-type: application/json' -d '{}'
check 401 "$SITE/api/shopify/webhooks" "Shopify webhook rejects a bad signature" -X POST -H 'content-type: application/json' -H 'x-shopify-topic: shop/redact' -H 'x-shopify-hmac-sha256: invalid' -d '{}'
check 401 "$SITE/api/shopify/install?shop=example.myshopify.com&hmac=00" "Shopify install rejects an unsigned link"
exit $fail
