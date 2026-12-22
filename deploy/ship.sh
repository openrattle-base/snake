#!/usr/bin/env bash
# Ships the snake API to a server:  bash deploy/ship.sh root@host ~/.ssh/key
# dist/ must hold the referee that CI proved and built (referee, referee.sha256, build.txt).
set -euo pipefail
HOST="$1"; KEY="$2"
cd "$(dirname "$0")/.."
test -f dist/referee || { echo "dist/referee is missing: download the 'referee' artifact of the Prove workflow into dist/"; exit 1; }
(cd dist && sha256sum -c referee.sha256)
TS=$(date -u +%Y%m%d%H%M%S)
REL=/opt/openrattle-snake/releases/$TS
SSH="ssh -i $KEY -o BatchMode=yes $HOST"
$SSH "mkdir -p $REL"
tar -cf - package.json package-lock.json server engine dist/referee dist/referee.sha256 dist/build.txt deploy/openrattle-snake.service | $SSH "tar -xf - -C $REL"
$SSH "set -e
cd $REL && chmod 755 dist/referee && (cd dist && sha256sum -c referee.sha256) && npm ci --omit=dev --no-audit --no-fund >/dev/null
cp $REL/deploy/openrattle-snake.service /etc/systemd/system/openrattle-snake.service
ln -sfn $REL /opt/openrattle-snake/current
systemctl daemon-reload && systemctl enable -q openrattle-snake && systemctl restart openrattle-snake
sleep 2; systemctl is-active openrattle-snake
ls -1dt /opt/openrattle-snake/releases/* | tail -n +4 | xargs -r rm -rf
echo shipped $REL"
