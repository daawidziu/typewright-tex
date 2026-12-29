#!/usr/bin/env bash
# Makes the format, which is LaTeX already loaded, so that a compile starts at
# once. Only the program that made a format can read it, so our pdfTeX needs its
# own. Runs in the container.
#
#   engine/format.sh <folder> <pdfTeX, as a command>
set -euo pipefail
source /repo/versions.env

folder="$1"
pdftex=("${@:2}")

# The date is part of the format.
SOURCE_DATE_EPOCH="$(date --utc --date="$TEXLIVE_DATE" +%s)"
export SOURCE_DATE_EPOCH FORCE_SOURCE_DATE=1

build="$(mktemp -d)"
cd "$build"
# These options come from the line for pdflatex in TeX Live's fmtutil.cnf.
if ! "${pdftex[@]}" -ini -jobname=pdflatex -progname=pdflatex \
  -translate-file=cp227.tcx '*pdflatex.ini' > output.txt; then
  cat output.txt
  exit 1
fi
mkdir -p "$folder"
cp pdflatex.fmt "$folder/"
