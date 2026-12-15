#!/bin/sh
# ExiWave's backend image without Docker (an ExiGit job VM has no container runtime), built to
# the same configuration as the repository's Dockerfile, inspected, then pushed.
#
#   Dockerfile                                  here
#   build stage: mvn -B -Dmaven.test.skip=true  ./mvnw -B -ntp -Dmaven.test.skip=true package
#     package (maven:3.9-eclipse-temurin-21)    (Java 21 and Maven from the job image)
#   FROM eclipse-temurin:21-jre-jammy           the same tag, through mirror.gcr.io; its digest
#                                               is printed and recorded with the image
#   useradd --system --uid 10001 exiwave        /etc/passwd and /etc/group entries for exiwave,
#     --home /app; /app owned by exiwave          uid and gid 10001, home /app; /app owned 10001
#   COPY --chown=exiwave ... /app/app.jar       /app/app.jar, 10001:10001, 0644
#   USER exiwave, WORKDIR /app, EXPOSE 8080     the same, set with crane mutate
#   ENV JAVA_TOOL_OPTIONS=...                   the same value, character for character
#   ENTRYPOINT ["java","-jar","/app/app.jar"]   the same; the base's CMD must be empty
#   HEALTHCHECK                                 not carried: ECS ignores an image's HEALTHCHECK
#                                               and probes with the task definition's own
#
# Steps (each a separate workflow step, so a failure says which):
#   sh scripts/exigit/image.sh build     the jar and the layer
#   sh scripts/exigit/image.sh push      to ECR as $REPOSITORY:<7-char commit> (staged as
#                                        <commit>-layer; tags are immutable), reused if present
#   sh scripts/exigit/image.sh inspect   checks the pushed image against the table above; the
#                                        deploy never starts on an image that fails it
# The image reference is handed on in .git/exigit-image (one line).
set -eu

BASE_IMAGE="mirror.gcr.io/library/eclipse-temurin:21-jre-jammy"
UID_GID=10001
JAVA_TOOL_OPTIONS_VALUE="-XX:MaxRAMPercentage=75 -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError -Djava.security.egd=file:/dev/./urandom"
ENTRYPOINT='["java","-jar","/app/app.jar"]'
WORK="$PWD/.git/exigit-image-build"
OUT="$PWD/.git/exigit-image"

# The registry login (crane auth login) is written to a directory of this step's own, outside
# the checkout, and removed when the step ends. Without this it lands in $HOME/.docker, and
# $HOME in the job VM is the checkout.
DOCKER_CONFIG=$(mktemp -d)
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT

: "${AWS_REGION:?AWS_REGION is not set}"
: "${ECR_REPOSITORY:?ECR_REPOSITORY is not set}"

registry() {
  account=$(aws sts get-caller-identity --query Account --output text)
  echo "$account.dkr.ecr.$AWS_REGION.amazonaws.com"
}

build() {
  sh scripts/exigit/maven.sh -B -ntp -Dmaven.test.skip=true package
  set -- target/exiwave-backend-*.jar
  [ "$#" -eq 1 ] && [ -f "$1" ] || { echo "expected exactly one target/exiwave-backend-*.jar, found: $*"; exit 1; }
  mkdir -p "$WORK"
  # The base's own /etc/passwd and /etc/group, with exiwave added, as useradd did.
  crane export --platform linux/amd64 "$BASE_IMAGE" - | tar -xf - -C "$WORK" etc/passwd etc/group
  python3 - "$1" "$WORK" "$UID_GID" <<'PY'
import io, os, sys, tarfile, time
jar, work, uid = sys.argv[1], sys.argv[2], int(sys.argv[3])
now = int(time.time())
def entry(name, data=None, mode=0o644, owner=uid, kind=tarfile.REGTYPE):
    ti = tarfile.TarInfo(name); ti.mtime = now; ti.uid = ti.gid = owner; ti.mode = mode; ti.type = kind
    if data is not None: ti.size = len(data)
    return ti, (io.BytesIO(data) if data is not None else None)
with open(os.path.join(work, "etc/passwd")) as f: passwd = f.read()
with open(os.path.join(work, "etc/group")) as f: group = f.read()
if ":%d:" % uid in passwd: sys.exit("the base image already has uid %d" % uid)
passwd = passwd.rstrip("\n") + "\nexiwave:x:%d:%d::/app:/usr/sbin/nologin\n" % (uid, uid)
group = group.rstrip("\n") + "\nexiwave:x:%d:\n" % uid
with open(jar, "rb") as f: app = f.read()
with tarfile.open(os.path.join(work, "layer.tar"), "w", format=tarfile.PAX_FORMAT) as t:
    for ti, fo in [entry("etc/passwd", passwd.encode(), 0o644, 0), entry("etc/group", group.encode(), 0o644, 0),
                   entry("app", None, 0o755, uid, tarfile.DIRTYPE), entry("app/app.jar", app, 0o644, uid)]:
        t.addfile(ti, fo)
PY
  echo "layer: $(sha256sum "$WORK/layer.tar" | awk '{print $1}') ($(basename "$1"))"
}

push() {
  reg=$(registry)
  aws ecr get-login-password --region "$AWS_REGION" | crane auth login "$reg" -u AWS --password-stdin > /dev/null
  tag=$(printf '%s' "$EXIGIT_SHA" | cut -c1-7)
  image="$reg/$ECR_REPOSITORY:$tag"
  # ECR tags here are immutable, so the final tag is written once, by crane mutate, with the
  # finished configuration. crane append writes the unconfigured image under a staging tag
  # <commit>-layer, never under the final one; a rerun after a failure reuses that staging image.
  staging="$reg/$ECR_REPOSITORY:$tag-layer"
  if crane manifest "$image" > /dev/null 2>&1; then
    echo "Image $image already exists in ECR; reusing it (inspect checks it)."
  else
    [ -f "$WORK/layer.tar" ] || { echo "no layer: run 'image.sh build' first"; exit 1; }
    base_digest=$(crane digest --platform linux/amd64 "$BASE_IMAGE")
    echo "base: $BASE_IMAGE@$base_digest"
    if crane manifest "$staging" > /dev/null 2>&1; then
      echo "staging image $staging is already in ECR; configuring it"
    else
      crane append --platform linux/amd64 -b "$BASE_IMAGE@$base_digest" -f "$WORK/layer.tar" -t "$staging" > /dev/null
    fi
    crane mutate "$staging" -t "$image" \
      --user exiwave --workdir /app --exposed-ports 8080/tcp \
      --entrypoint java,-jar,/app/app.jar \
      --env "JAVA_TOOL_OPTIONS=$JAVA_TOOL_OPTIONS_VALUE" \
      --label "org.opencontainers.image.revision=$EXIGIT_SHA" \
      --label "org.opencontainers.image.base.name=$BASE_IMAGE" \
      --label "org.opencontainers.image.base.digest=$base_digest" > /dev/null
  fi
  printf '%s\n' "$image" > "$OUT"
  echo "image: $image ($(crane digest "$image"))"
}

inspect() {
  reg=$(registry)
  aws ecr get-login-password --region "$AWS_REGION" | crane auth login "$reg" -u AWS --password-stdin > /dev/null
  image=$(cat "$OUT")
  crane config "$image" > "$WORK/config.json"
  python3 - "$WORK/config.json" "$JAVA_TOOL_OPTIONS_VALUE" "$ENTRYPOINT" <<'PY'
import json, sys
cfg = json.load(open(sys.argv[1]))["config"]
want_opts, want_ep = sys.argv[2], json.loads(sys.argv[3])
env = dict(e.split("=", 1) for e in cfg.get("Env") or [])
checks = [
    ("user is exiwave", cfg.get("User") == "exiwave"),
    ("working directory is /app", cfg.get("WorkingDir") == "/app"),
    ("port 8080/tcp is exposed", "8080/tcp" in (cfg.get("ExposedPorts") or {})),
    ("entrypoint is java -jar /app/app.jar", cfg.get("Entrypoint") == want_ep),
    ("no CMD (the Dockerfile's ENTRYPOINT resets the base's)", not cfg.get("Cmd")),
    ("JAVA_TOOL_OPTIONS is the Dockerfile's", env.get("JAVA_TOOL_OPTIONS") == want_opts),
    ("the base is a Temurin 21 JRE", env.get("JAVA_VERSION", "").startswith("jdk-21")),
]
bad = [name for name, ok in checks if not ok]
for name, ok in checks: print(("ok   " if ok else "FAIL ") + name)
if bad:
    print(json.dumps(cfg, indent=2)); sys.exit("the image does not match the Dockerfile: " + "; ".join(bad))
PY
  # The application layer: what the Dockerfile's useradd and COPY made.
  if [ -f "$WORK/layer.tar" ]; then
    python3 - "$WORK/layer.tar" "$UID_GID" <<'PY'
import sys, tarfile
uid = int(sys.argv[2]); t = tarfile.open(sys.argv[1])
m = {i.name: i for i in t.getmembers()}
passwd = t.extractfile("etc/passwd").read().decode()
checks = [
    ("/app/app.jar is owned by uid %d" % uid, "app/app.jar" in m and m["app/app.jar"].uid == uid),
    ("/app is owned by uid %d" % uid, "app" in m and m["app"].uid == uid and m["app"].isdir()),
    ("exiwave is uid %d with home /app" % uid, ("exiwave:x:%d:%d::/app:" % (uid, uid)) in passwd),
]
for name, ok in checks: print(("ok   " if ok else "FAIL ") + name)
if not all(ok for _, ok in checks): sys.exit("the application layer does not match the Dockerfile")
PY
  else
    echo "the image was reused from ECR; its configuration was inspected above"
  fi
  echo "image matches the Dockerfile: $image"
}

case "${1:-}" in
  build) build ;;
  push) push ;;
  inspect) inspect ;;
  *) echo "usage: image.sh build|push|inspect"; exit 2 ;;
esac
