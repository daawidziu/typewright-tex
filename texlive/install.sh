#!/usr/bin/env bash
# Turns the downloaded archives into a TeX Live installation, without
# documentation and sources, and with the programs from engine/build.sh. Runs in
# the container.
set -euo pipefail
source /repo/versions.env

texlive="/usr/local/texlive/$TEXLIVE_YEAR"
programs="$texlive/bin/x86_64-linux"
scripts="$texlive/texmf-dist/scripts/texlive"
unpacked="$texlive/.unpacked"

if [ "$(cat "$unpacked" 2>/dev/null)" != "$TEXLIVE_DATE" ]; then
  cd /work/downloads
  sha512sum --check <<CHECKSUMS
$TEXLIVE_TEXMF_SHA512  texlive-$TEXLIVE_DATE-texmf.tar.xz
$TEXLIVE_EXTRA_SHA512  texlive-$TEXLIVE_DATE-extra.tar.xz
CHECKSUMS

  rm -rf "$texlive"
  mkdir -p "$texlive"
  tar -xJf "texlive-$TEXLIVE_DATE-texmf.tar.xz" -C "$texlive" --strip-components=1 \
    --exclude="texlive-$TEXLIVE_DATE-texmf/texmf-dist/doc" \
    --exclude="texlive-$TEXLIVE_DATE-texmf/texmf-dist/source"
  tar -xJf "texlive-$TEXLIVE_DATE-extra.tar.xz" -C "$texlive" --strip-components=1 \
    "texlive-$TEXLIVE_DATE-extra/tlpkg"
  echo "$TEXLIVE_DATE" > "$unpacked"
fi

# TeX must not look for a user's own files.
cat > "$texlive/texmf.cnf" <<'SETTINGS'
TEXMFHOME = /nonexistent/texmf
TEXMFVAR = /nonexistent/texmf-var
TEXMFCONFIG = /nonexistent/texmf-config
SETTINGS

rm -rf "$texlive/bin" "$texlive/texmf-var"
mkdir -p "$programs"
cd /work/build/native/texk
cp web2c/pdftex web2c/bibtex kpathsea/kpsewhich "$programs/"
ln -s pdftex "$programs/pdflatex"
export PATH="$programs:$PATH"

# The rest is what the official installer does at the end. It lists all files,
# so that TeX doesn't search the folders. It collects the fonts of all packages
# in one list, and it makes the format. The archives have a file list already,
# but it includes the documentation.
rm -f "$texlive/texmf-dist/ls-R"
perl "$scripts/mktexlsr.pl" --sort "$texlive/texmf-dist"
perl "$scripts/updmap.pl" --sys --quiet
/repo/engine/format.sh "$texlive/texmf-var/web2c/pdftex" pdftex
perl "$scripts/mktexlsr.pl" --sort "$texlive/texmf-var"
