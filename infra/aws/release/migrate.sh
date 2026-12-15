#!/usr/bin/env bash
# Applies Kathavi's release migrations to the self-hosted Supabase on EC2, through Systems Manager (no SSH, no open ports).
# Takes a database backup to S3 first. Every release migration is safe to re-run.
#   AWS_REGION=ap-south-1 bash infra/aws/release/migrate.sh            # 004 onwards
#   bash infra/aws/release/migrate.sh supabase/migrations/006_x.sql     # specific files
set -euo pipefail
REGION="${AWS_REGION:-ap-south-1}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
# release migrations 004 onwards (a pattern with no match must not stop the script; works on macOS's bash 3.2)
if [ $# -gt 0 ]; then FILES=("$@"); else FILES=($( (ls "$ROOT"/supabase/migrations/00[4-9]_*.sql "$ROOT"/supabase/migrations/0[1-9][0-9]_*.sql 2>/dev/null || true) | sort -u)); fi
[ ${#FILES[@]} -gt 0 ] || { echo "No migrations found under $ROOT/supabase/migrations."; exit 1; }
echo "Kathavi: applying ${#FILES[@]} migration file(s) in $REGION"
IID="$(aws ec2 describe-instances --region "$REGION" --filters Name=tag:Name,Values=kathavi-supabase Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)"
[ "$IID" = "None" ] || [ -z "$IID" ] && { echo "No running kathavi-supabase instance in $REGION."; exit 1; }
echo "Database server: $IID ($REGION)"

run() { # run a shell script on the server and print its output; fail if it fails
  local cmd_id status
  cmd_id="$(aws ssm send-command --region "$REGION" --instance-ids "$IID" --document-name AWS-RunShellScript --comment "kathavi release: $2" \
    --parameters "$(python3 -c 'import json,sys;print(json.dumps({"commands":[sys.argv[1]],"executionTimeout":["600"]}))' "$1")" --query Command.CommandId --output text)"
  for _ in $(seq 1 120); do
    sleep 3
    status="$(aws ssm get-command-invocation --region "$REGION" --command-id "$cmd_id" --instance-id "$IID" --query Status --output text 2>/dev/null || echo Pending)"
    case "$status" in Success|Failed|Cancelled|TimedOut) break;; esac
  done
  aws ssm get-command-invocation --region "$REGION" --command-id "$cmd_id" --instance-id "$IID" --query '[StandardOutputContent,StandardErrorContent]' --output text | sed '/^\s*$/d'
  [ "$status" = "Success" ] || { echo "✗ $2 ($status)"; exit 1; }
  echo "✓ $2"
}

run "sudo /usr/local/bin/kathavi-backup" "backup to S3 before migrating"
for f in "${FILES[@]}"; do
  b64="$(base64 < "$f" | tr -d '\n')"   # works on macOS and Linux
  run "echo '$b64' | base64 -d | sudo docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q" "$(basename "$f")"
done
run "sudo docker exec supabase-db psql -U postgres -d postgres -tAc \"select string_agg(tablename, ', ' order by tablename) from pg_tables where schemaname='public' and tablename in ('vx_fidelity','vx_approvals','vx_events','vx_brand_memory','vx_partner_codes','vx_shopify_installs')\"" "release tables present"
