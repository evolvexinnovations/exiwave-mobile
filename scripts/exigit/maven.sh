#!/bin/sh
# Maven on an ExiGit hosted runner: ./mvnw with the job's egress proxy.
#
# The job VM reaches the internet only through the host's egress proxy, which ExiGit gives each
# step as HTTPS_PROXY/HTTP_PROXY and NO_PROXY. curl honours those (so ./mvnw's own download of
# Maven works), but Java and Maven do not: Maven resolves repo.maven.apache.org directly, the VM
# has no outside DNS, and the build fails with "Unknown host". This writes ~/.m2/settings.xml with
# the same proxy (host and port only; never credentials) and then runs ./mvnw with it (-s) and the
# arguments given. Local addresses (the integration tests' PostgreSQL and Valkey) bypass it.
#
# Outside ExiGit (no HTTPS_PROXY) it writes nothing and is just ./mvnw.
set -eu

proxy=${HTTPS_PROXY:-${https_proxy:-}}
if [ -n "$proxy" ]; then
  hostport=${proxy#*://}
  hostport=${hostport%%/*}
  case $hostport in *@*) echo "maven.sh: HTTPS_PROXY carries credentials; refusing to write them to settings.xml" >&2; exit 1 ;; esac
  host=${hostport%:*}
  port=${hostport##*:}
  case $host in '' | *[!A-Za-z0-9.-]*) echo "maven.sh: cannot read a host from HTTPS_PROXY" >&2; exit 1 ;; esac
  case $port in '' | *[!0-9]*) echo "maven.sh: cannot read a port from HTTPS_PROXY" >&2; exit 1 ;; esac

  settings="$HOME/.m2/settings.xml"
  mkdir -p "$HOME/.m2"
  if [ -f "$settings" ] && ! grep -q 'exigit-egress' "$settings"; then
    echo "maven.sh: $settings exists and was not written by this script; not replacing it" >&2
    exit 1
  fi
  cat >"$settings" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!-- Written by scripts/exigit/maven.sh for this job: the ExiGit egress proxy. -->
<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://maven.apache.org/SETTINGS/1.2.0 https://maven.apache.org/xsd/settings-1.2.0.xsd">
  <proxies>
    <proxy>
      <id>exigit-egress-https</id>
      <active>true</active>
      <protocol>https</protocol>
      <host>$host</host>
      <port>$port</port>
      <nonProxyHosts>localhost|127.0.0.1</nonProxyHosts>
    </proxy>
    <proxy>
      <id>exigit-egress-http</id>
      <active>true</active>
      <protocol>http</protocol>
      <host>$host</host>
      <port>$port</port>
      <nonProxyHosts>localhost|127.0.0.1</nonProxyHosts>
    </proxy>
  </proxies>
</settings>
XML
  echo "maven.sh: Maven uses the job's egress proxy $host:$port"
  # Maven finds ~/.m2 through Java's user.home, which comes from the VM's passwd entry, not $HOME;
  # in the job VM they differ. So name the settings file and the local repository (the path the
  # workflows cache) explicitly rather than relying on either.
  exec ./mvnw -s "$settings" -Dmaven.repo.local="$HOME/.m2/repository" "$@"
fi

exec ./mvnw "$@"
