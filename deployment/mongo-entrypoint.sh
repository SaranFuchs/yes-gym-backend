#!/bin/sh
set -eu
umask 077
mkdir -p /security
if [ ! -s /security/keyfile ]; then
  openssl rand -base64 756 > /security/keyfile.tmp
  chown mongodb:mongodb /security/keyfile.tmp
  chmod 400 /security/keyfile.tmp
  mv /security/keyfile.tmp /security/keyfile
fi
chown mongodb:mongodb /security/keyfile
chmod 400 /security/keyfile
exec /usr/local/bin/docker-entrypoint.sh mongod --replSet yesgym-local-rs --bind_ip_all --auth --keyFile /security/keyfile
