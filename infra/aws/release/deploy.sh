#!/usr/bin/env bash
# One command to ship Releases 1-2 to AWS (Mumbai): tests → database backup + migrations → Amplify environment → release → smoke test.
#   cp infra/aws/release/release.env.example infra/aws/release/release.env   # fill in, never commit
#   AWS_REGION=ap-south-1 bash infra/aws/release/deploy.sh [--branch main] [--skip-tests]
set -euo pipefail
REGION="${AWS_REGION:-ap-south-1}"; BRANCH=main; SKIP_TESTS=0; SITE="${SITE_URL:-https://kathavi.com}"
while [ $# -gt 0 ]; do case "$1" in --branch) BRANCH="$2"; shift 2;; --skip-tests) SKIP_TESTS=1; shift;; *) echo "unknown option $1"; exit 2;; esac; done
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

step "Preflight"
aws sts get-caller-identity --query Arn --output text
# release.env is optional: keys already set in the Amplify console are kept as they are
ENV_FILE="$HERE/release.env"; [ -f "$ENV_FILE" ] || { echo "No release.env: keeping the Amplify environment as it is."; ENV_FILE=""; }
APP_ID="$(aws amplify list-apps --region "$REGION" --query "apps[?contains(repository, 'viralos')].appId | [0]" --output text)"
[ "$APP_ID" = "None" ] && { echo "No Amplify app connected to the viralos repository in $REGION."; exit 1; }
echo "Amplify app $APP_ID, branch $BRANCH"

if [ "$SKIP_TESTS" = 0 ] && ! command -v npm >/dev/null; then echo "Node.js is not installed here: skipping local tests (CI already ran them on this commit)."; SKIP_TESTS=1; fi
if [ "$SKIP_TESTS" = 0 ]; then
  step "Tests (unit, database, browser)"
  (cd "$ROOT" && npm ci --silent && npm run typecheck && npm test)
fi

step "Database: backup, then migrations"
AWS_REGION="$REGION" bash "$HERE/migrate.sh"

if [ -n "$ENV_FILE" ]; then
step "Amplify environment (merged with what is already there; nothing is removed)"
python3 - "$ENV_FILE" "$REGION" "$APP_ID" "$BRANCH" <<'PY'
import json, subprocess, sys
env_file, region, app, branch = sys.argv[1:]
new = {}
for line in open(env_file):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line: continue
    k, v = line.split("=", 1)
    if v.strip(): new[k.strip()] = v.strip()
if "KATHAVI_TEST" in new: sys.exit("KATHAVI_TEST must never be set in production.")
cur = json.loads(subprocess.check_output(["aws", "amplify", "get-branch", "--region", region, "--app-id", app, "--branch-name", branch]))["branch"].get("environmentVariables", {})
merged = {**cur, **new}
subprocess.check_call(["aws", "amplify", "update-branch", "--region", region, "--app-id", app, "--branch-name", branch, "--environment-variables", json.dumps(merged)], stdout=subprocess.DEVNULL)
print("set:", ", ".join(sorted(new)) or "(nothing new)")
missing = [k for k in ["VX_SERVER_SECRET", "VX_ENCRYPTION_KEY", "ANTHROPIC_API_KEY", "FAL_KEY", "ELEVENLABS_API_KEY"] if not merged.get(k)]
if missing: print("warning: not set:", ", ".join(missing))
PY
fi

step "Release"
JOB="$(aws amplify start-job --region "$REGION" --app-id "$APP_ID" --branch-name "$BRANCH" --job-type RELEASE --query jobSummary.jobId --output text)"
for _ in $(seq 1 120); do
  S="$(aws amplify get-job --region "$REGION" --app-id "$APP_ID" --branch-name "$BRANCH" --job-id "$JOB" --query job.summary.status --output text)"
  printf '\r  build %s: %-12s' "$JOB" "$S"; case "$S" in SUCCEED) echo; break;; FAILED|CANCELLED) echo; echo "Amplify build $S. Logs: Amplify console → $BRANCH → build $JOB"; exit 1;; esac; sleep 15
done

step "Smoke test"
SITE_URL="$SITE" bash "$HERE/smoke.sh"
echo; echo "The release is live on $SITE."
