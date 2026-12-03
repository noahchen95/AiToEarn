#!/bin/sh
# Test the real Nginx route split against synthetic upstreams on an isolated network.
set -eu
umask 077
cd "$(dirname "$0")"
D=$PWD
net=aitoearn-owner-fixture-$$
base=${NODE_IMAGE:-node:22-bookworm-slim}
nginx=${NGINX_IMAGE:-nginx:1.28-alpine}
cleanup() {
  docker rm -f "$net-edge" "$net-auth" "$net-upstream" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  unlink config.json 2>/dev/null || true
  rm -rf "$D/fixture-state-$$"
}
test ! -e config.json
state="$D/fixture-state-$$"
mkdir "$state"
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
docker network create --internal "$net" >/dev/null
docker run --pull=never --rm --network none "$base" node -e 'const{randomBytes}=require("crypto"); console.log(JSON.stringify({origin:"https://fabu.hnqct.cn",ownerId:randomBytes(12).toString("hex"),secret:randomBytes(32).toString("hex")}))' > config.json
docker run --pull=never -d --name "$net-auth" --network "$net" --network-alias owner-auth -v "$D/server.mjs:/app/server.mjs:ro" -v "$D/config.json:/run/owner-auth/config.json:ro" -v "$state:/state" "$base" node /app/server.mjs >/dev/null
docker exec "$net-auth" node /app/server.mjs open-setup
docker run --pull=never -d --name "$net-upstream" --network "$net" --network-alias aitoearn-web --network-alias aitoearn-server --network-alias aitoearn-ai -v "$D:/fixture:ro" "$base" node /fixture/edge-fixture.mjs >/dev/null
docker run --pull=never -d --name "$net-edge" --network "$net" --user 101:101 --entrypoint nginx -v "$D/edge.conf:/etc/nginx/nginx.conf:ro" -v "$D/owner-api-headers.inc:/etc/nginx/owner-api-headers.inc:ro" -v "$D/owner-public-health.inc:/etc/nginx/owner-public-health.inc:ro" "$nginx" -g 'daemon off;' >/dev/null
docker exec "$net-edge" nginx -t
# Share the edge loopback so the exact production IP allowlist works unchanged.
cmd='fetch("http://127.0.0.1:8080/api/health").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'
for n in 1 2 3 4 5 6; do
  if docker run --pull=never --rm --network "container:$net-edge" "$base" node -e "$cmd"; then break; fi
  sleep 1
done
# Approve only the disposable SQLite request in this fixture network.
docker run --pull=never --rm --network "container:$net-edge" -v "$D:/fixture:ro" -v "$state:/state" "$base" node --input-type=module -e '
import { verifyEdge } from "/fixture/edge-smoke.mjs";
import { openStore, approvePair } from "/fixture/server.mjs";
await verifyEdge({base:"http://127.0.0.1:8080",origin:"https://fabu.hnqct.cn",approve(label){const db=openStore("/state/owner.sqlite");try{if(!approvePair(db,label))throw Error("fixture approval failed")}finally{db.close()}}});
console.log("EDGE_FIXTURE_OK");'
