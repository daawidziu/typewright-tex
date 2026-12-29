#!/usr/bin/env bash
# Runs our WebAssembly program in the current folder, as if it were the one with
# the same name in TeX Live. Runs in the container.
#
#   engine/wasm.sh pdflatex main.tex
set -euo pipefail
source /repo/versions.env

texlive="/usr/local/texlive/$TEXLIVE_YEAR"
name="$1"
shift

case "$name" in
  pdflatex) program=pdftex ;;
  *) program="$name" ;;
esac

# pdfTeX finds TeX Live from its own path, which it looks up in PATH. On the way
# it looks at every folder, so it has to see /usr.
# LaTeX looks for /dev/null to find out whether it runs on Unix. The third
# folder replaces the format of the normal pdfTeX with ours.
exec wasmtime run -C cache=y \
  --env SOURCE_DATE_EPOCH --env FORCE_SOURCE_DATE \
  --env PWD="$PWD" --env PATH="$texlive/bin/x86_64-linux" --argv0 "$name" \
  --dir /usr \
  --dir /dev \
  --dir "/work/dist::$texlive/texmf-var/web2c/pdftex" \
  --dir "$PWD" \
  "/work/dist/$program.wasm" "$@"
