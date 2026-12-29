#!/usr/bin/env bash
# Downloads the official TeX Live archives, 4.6 GB, to .work/downloads.
# install.sh checks them.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
source "$root/versions.env"

mkdir -p "$root/.work/downloads"
cd "$root/.work/downloads"

for part in texmf extra; do
  file="texlive-$TEXLIVE_DATE-$part.tar.xz"
  if [ ! -f "$file" ]; then
    # A download that stopped continues where it was.
    curl -fL --retry 5 -C - -o "$file.part" "$TEXLIVE_MIRROR/$TEXLIVE_YEAR/$file"
    mv "$file.part" "$file"
  fi
done
