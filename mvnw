#!/bin/sh
# Minimal Maven wrapper: uses the Maven distribution named in .mvn/wrapper/maven-wrapper.properties,
# downloading it once into ~/.m2/wrapper/dists. Falls back to a system `mvn` if present.
set -e
BASE="$(cd "$(dirname "$0")" && pwd)"
PROPS="$BASE/.mvn/wrapper/maven-wrapper.properties"
URL="$(grep '^distributionUrl=' "$PROPS" | cut -d= -f2-)"
NAME="$(basename "$URL" -bin.zip)"
DIST_DIR="${MAVEN_USER_HOME:-$HOME/.m2}/wrapper/dists/$NAME"
if [ ! -x "$DIST_DIR/$NAME/bin/mvn" ]; then
  if command -v mvn >/dev/null 2>&1 && [ -z "$MVNW_FORCE_DOWNLOAD" ]; then
    exec mvn "$@"
  fi
  mkdir -p "$DIST_DIR"
  echo "Downloading $URL" >&2
  if command -v curl >/dev/null 2>&1; then curl -fsSL -o "$DIST_DIR/dist.zip" "$URL"; else wget -qO "$DIST_DIR/dist.zip" "$URL"; fi
  (cd "$DIST_DIR" && unzip -q dist.zip && rm dist.zip)
fi
exec "$DIST_DIR/$NAME/bin/mvn" "$@"
