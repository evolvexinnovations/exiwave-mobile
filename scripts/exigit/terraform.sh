#!/bin/sh
# Terraform 1.9.8 for an ExiGit job, as hashicorp/setup-terraform installed it on GitHub: the
# official release zip from releases.hashicorp.com, refused unless its SHA-256 is both HashiCorp's
# published value and the one pinned here. Never OpenTofu.
#
#   sh scripts/exigit/terraform.sh install
#   sh scripts/exigit/terraform.sh run <terraform arguments>
set -eu

VERSION=1.9.8
ZIP="terraform_${VERSION}_linux_amd64.zip"
# HashiCorp's published SHA-256 for $ZIP (terraform_${VERSION}_SHA256SUMS). Confirm against the
# release page before the first run; a mismatch with the downloaded SHA256SUMS fails the job.
PINNED_SHA256=186e0145f5e5f2eb97cbd785bc78f21bae4ef15119349f6ad4fa535b83b10df8
BASE="https://releases.hashicorp.com/terraform/$VERSION"
DIR="$PWD/.git/exigit-terraform"
BIN="$DIR/terraform"

install() {
  mkdir -p "$DIR"
  curl -fsSL --retry 3 -o "$DIR/$ZIP" "$BASE/$ZIP"
  curl -fsSL --retry 3 -o "$DIR/SHA256SUMS" "$BASE/terraform_${VERSION}_SHA256SUMS"
  published=$(awk -v f="$ZIP" '$2 == f {print $1}' "$DIR/SHA256SUMS")
  got=$(sha256sum "$DIR/$ZIP" | awk '{print $1}')
  [ -n "$published" ] || { echo "HashiCorp's SHA256SUMS has no entry for $ZIP"; exit 1; }
  [ "$published" = "$PINNED_SHA256" ] || { echo "HashiCorp's published SHA-256 for $ZIP ($published) is not the pinned one ($PINNED_SHA256)"; exit 1; }
  [ "$got" = "$PINNED_SHA256" ] || { echo "$ZIP does not match its SHA-256 ($got != $PINNED_SHA256)"; exit 1; }
  (cd "$DIR" && unzip -oq "$ZIP" terraform && rm -f "$ZIP")
  chmod 0755 "$BIN"
  "$BIN" version | head -1
}

case "${1:-}" in
  install) install ;;
  run)
    shift
    [ -x "$BIN" ] || { echo "Terraform is not installed: run 'terraform.sh install' first"; exit 1; }
    exec "$BIN" "$@"
    ;;
  *) echo "usage: terraform.sh install | run <arguments>"; exit 2 ;;
esac
