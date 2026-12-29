#!/usr/bin/env bash
# Compiles a document with the real latexmk and the normal pdfTeX and BibTeX, for
# compare.ts. Runs in the container.
#
#   bench/latexmk.sh <folder> <main file> [option of latexmk]
set -euo pipefail
source /repo/versions.env

export PATH="/usr/local/texlive/$TEXLIVE_YEAR/bin/x86_64-linux:$PATH"
# The same date and the same line length in the log as in our compiler.
SOURCE_DATE_EPOCH="$(date --utc --date="$TEXLIVE_DATE" +%s)"
export SOURCE_DATE_EPOCH FORCE_SOURCE_DATE=1 max_print_line=10000

cd "$1"
# Some documents print the date of a file.
find . -exec touch --date="@$SOURCE_DATE_EPOCH" {} +
perl "/usr/local/texlive/$TEXLIVE_YEAR/texmf-dist/scripts/latexmk/latexmk.pl" \
  -norc -pdf -interaction=nonstopmode -file-line-error -synctex=1 "${@:3}" "$2"
