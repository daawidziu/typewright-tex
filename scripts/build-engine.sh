#!/usr/bin/env bash
# Builds the engine and everything it needs: the container, TeX Live, and the
# format. Steps that are already done take little time.
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
source versions.env
set +a

docker build --tag typewright-tex --file engine/Dockerfile \
  --build-arg DEBIAN_IMAGE \
  --build-arg WASI_SDK_VERSION --build-arg WASI_SDK_SHA256 \
  --build-arg WASMTIME_VERSION --build-arg WASMTIME_SHA256 \
  --build-arg TEXLIVE_SOURCE_COMMIT --build-arg TEXLIVE_SOURCE_SHA256 \
  .
texlive/download.sh

scripts/container.sh engine/build.sh
scripts/container.sh texlive/install.sh
scripts/container.sh engine/format.sh /work/dist /repo/engine/wasm.sh pdftex

ls -l .work/dist
