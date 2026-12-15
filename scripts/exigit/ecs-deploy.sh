#!/bin/sh
# ExiWave's ECS rollout from an ExiGit job, with the AWS CLI, doing what GitHub's
# aws-actions/amazon-ecs-render-task-definition and amazon-ecs-deploy-task-definition did:
# the service's current task definition, with the backend container's image replaced, registered
# as a new revision; the service moved to it; and the rollout awaited until the service is stable.
# Then the public health check, and, if anything fails, what GitHub's "Why did the new task die?"
# step printed (an ExiGit job stops at the first failing step, so it is part of this one).
#
#   sh scripts/exigit/ecs-deploy.sh
set -eu

: "${AWS_REGION:?}" "${ECS_CLUSTER:?}" "${ECS_SERVICE:?}" "${ECS_TASK_FAMILY:?}" "${CONTAINER_NAME:?}" "${HEALTH_URL:?}"
IMAGE=$(cat "$PWD/.git/exigit-image")
WORK="$PWD/.git/exigit-deploy"
mkdir -p "$WORK"

diagnose() {
  echo "== Service events (newest first) =="
  aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
    --query 'services[0].events[:25].[createdAt,message]' --output text | cut -c1-400 || true
  echo; echo "== Recently STOPPED tasks in the cluster =="
  TASKS=$(aws ecs list-tasks --cluster "$ECS_CLUSTER" --desired-status STOPPED --query 'taskArns[:5]' --output text || true)
  if [ -z "$TASKS" ] || [ "$TASKS" = "None" ]; then echo "(none kept by ECS: the service events above carry the reason)"; return; fi
  # shellcheck disable=SC2086 # the task list is meant to split
  aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks $TASKS \
    --query 'tasks[].{task:taskArn,stoppedAt:stoppedAt,reason:stoppedReason,container:containers[0].reason,exit:containers[0].exitCode}' --output table || true
  LOG_GROUP="/ecs/$ECS_CLUSTER/backend"
  for T in $TASKS; do
    ID=${T##*/}
    STREAM="$CONTAINER_NAME/$CONTAINER_NAME/$ID"
    echo; echo "== Log tail for task $ID (noise filtered) =="
    aws logs get-log-events --log-group-name "$LOG_GROUP" --log-stream-name "$STREAM" --limit 600 --start-from-head false \
      --query 'events[].message' --output text > "$WORK/tail-$ID.txt" || { echo "(could not read log stream $STREAM)"; continue; }
    grep -v 'export spans' "$WORK/tail-$ID.txt" | grep -v 'localhost/127.0.0.1:4318' > "$WORK/clean-$ID.txt" || true
    echo "-- important lines --"
    grep -Ei 'ERROR|Caused by|Flyway|Migration|APPLICATION FAILED|Exception|refused|secret|Started ExiWave|Shutdown|OutOfMemory|Killed' "$WORK/clean-$ID.txt" | cut -c1-700 | tail -40 || true
    echo "-- last 25 lines (any level) --"
    tail -25 "$WORK/clean-$ID.txt" | cut -c1-700
  done
}
fail() { echo "$1"; diagnose; exit 1; }

echo "== Task definition: $ECS_TASK_FAMILY, image $IMAGE =="
aws ecs describe-task-definition --task-definition "$ECS_TASK_FAMILY" --query taskDefinition --output json \
  > "$WORK/taskdef.json"
# Render: the fields ECS will not take back removed, and the named container's image, and nothing
# else, replaced (as amazon-ecs-render-task-definition does). Python, which the job image has.
python3 - "$WORK/taskdef.json" "$WORK/taskdef-new.json" "$CONTAINER_NAME" "$IMAGE" <<'PY' || fail "the task definition could not be rendered"
import json, sys
src, dst, name, image = sys.argv[1:5]
td = json.load(open(src))
for k in ("taskDefinitionArn", "revision", "status", "requiresAttributes", "compatibilities",
          "registeredAt", "registeredBy", "deregisteredAt", "enableFaultInjection"):
    td.pop(k, None)
hits = [c for c in td.get("containerDefinitions", []) if c.get("name") == name]
if len(hits) != 1:
    sys.exit("no single container named %s" % name)
hits[0]["image"] = image
json.dump(td, open(dst, "w"))
PY

ARN=$(aws ecs register-task-definition --cli-input-json "file://$WORK/taskdef-new.json" \
  --query 'taskDefinition.taskDefinitionArn' --output text) || fail "the new task definition was not registered"
echo "registered $ARN"

aws ecs update-service --cluster "$ECS_CLUSTER" --service "$ECS_SERVICE" --task-definition "$ARN" > /dev/null \
  || fail "the service was not moved to $ARN"
echo "waiting for $ECS_SERVICE to be stable on $ARN"
aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" || fail "the service did not become stable"
RUNNING=$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
  --query 'services[0].deployments[?status==`PRIMARY`].taskDefinition | [0]' --output text)
[ "$RUNNING" = "$ARN" ] || fail "the service is stable on $RUNNING, not on $ARN (a rollback?)"

echo "== Health: $HEALTH_URL =="
for _ in $(seq 1 20); do
  if curl -fsS "$HEALTH_URL" > /dev/null; then echo healthy; exit 0; fi
  sleep 15
done
fail "health check did not pass"
