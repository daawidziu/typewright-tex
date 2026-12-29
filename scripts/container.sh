#!/usr/bin/env bash
# Runs a command in the build container, without a network connection.
#
#   scripts/container.sh engine/build.sh
#
# The repo is at /repo, read-only. The scripts write only to .work, which is at
# /work. TeX Live is where its own installer puts it.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/.work/texlive"

exec docker run --rm --init --network none \
  --user "$(id -u):$(id -g)" \
  --env HOME=/tmp \
  --volume "$root:/repo:ro" \
  --volume "$root/.work:/work" \
  --volume "$root/.work/texlive:/usr/local/texlive" \
  --workdir /repo \
  typewright-tex "$@"
