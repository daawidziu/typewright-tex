#!/usr/bin/env bash
# Unpacks an archive from the internet into a folder, if its checksum is right.
#
#   download <folder> <sha256> <address>
set -euo pipefail

archive="$(mktemp)"
curl -fsSL --retry 3 "$3" -o "$archive"
echo "$2  $archive" | sha256sum --check --quiet
mkdir -p "$1"
tar -xf "$archive" -C "$1" --strip-components=1
rm "$archive"
