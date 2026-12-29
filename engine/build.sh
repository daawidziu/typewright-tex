#!/usr/bin/env bash
# Builds pdfTeX and BibTeX from the unchanged source of TeX Live, twice:
#
# - for this computer, because the WebAssembly build runs some of its programs, and
#   because bench/compare.ts compares our results with the normal pdfTeX
# - for WebAssembly
#
# Runs in the container. It does nothing if the result is up to date.
set -euo pipefail

build=/work/build
native="$build/native"
wasm="$build/wasm"
wasi=/repo/engine/wasi

inputs="$(cat /repo/versions.env /repo/engine/{Dockerfile,build.sh} \
  "$wasi"/*.* "$wasi"/include/*.h "$wasi"/include/sys/*.h | sha256sum)"
if [ "$(cat "$build/inputs" 2>/dev/null)" = "$inputs" ]; then
  echo "The engine is up to date."
  exit
fi
rm -rf "$build"

# Builds only pdfTeX and what always comes with it, such as BibTeX. No program
# may start another one to make a missing font or format.
options=(
  --disable-all-pkgs
  --enable-web2c
  --enable-pdftex
  --enable-synctex
  --disable-native-texlive-build
  --disable-multiplatform
  --disable-shared
  --enable-static
  --without-x
  --without-system-zlib
  --without-system-libpng
  --without-system-xpdf
  --disable-texprof
  --disable-tex --disable-etex
  --disable-ptex --disable-eptex --disable-uptex --disable-euptex
  --disable-aleph --disable-hitex
  --disable-luatex --disable-luajittex --disable-luahbtex --disable-luajithbtex
  --disable-mp --disable-pmp --disable-upmp
  --disable-xetex
  --disable-mf --disable-mf-nowin --disable-mflua --disable-mfluajit
  --disable-mktexmf-default --disable-mktexpk-default --disable-mktextfm-default
  --disable-mktexfmt-default --disable-mkocp-default --disable-mkofm-default
  --disable-mktextex-default
)

# make also configures the parts of TeX Live that we don't build. That takes
# minutes, and some of them can't be configured for WASI. With an empty
# Makefile, make skips them.
skip_unused_parts() {
  local group part configured built
  for group in libs texk; do
    configured="$(sed -n 's/^CONF_SUBDIRS = //p' "$group/Makefile")"
    built=" $(sed -n 's/^MAKE_SUBDIRS = //p' "$group/Makefile") "
    for part in $configured; do
      if [[ "$built" != *" $part "* ]]; then
        mkdir -p "$group/$part"
        echo "all:" > "$group/$part/Makefile"
      fi
    done
  done
}

mkdir -p "$native"
cd "$native"
/src/texlive/configure "${options[@]}"
skip_unused_parts
make -j"$(nproc)"
# The WebAssembly build looks for otangle, although nothing uses it.
make -C texk/web2c otangle

# The WebAssembly build finds tangle, ctangle, tie, and otangle here.
export PATH="$native/texk/web2c:$PATH"

flags=(
  -O2
  # setjmp needs WebAssembly's exceptions, in their standard version.
  -mllvm -wasm-enable-sjlj
  -mllvm -wasm-use-legacy-eh=false
  -D_WASI_EMULATED_SIGNAL
  -D_WASI_EMULATED_PROCESS_CLOCKS
  -D_WASI_EMULATED_GETPID
  -D_WASI_EMULATED_MMAN
  -isystem "$wasi/include"
  -include "$wasi/compat.h"
)

mkdir -p "$wasm/compat"
cd "$wasm"
for file in compat png; do
  "$WASI_SDK/bin/clang" "${flags[@]}" -c "$wasi/$file.c" -o "compat/$file.o"
done
"$WASI_SDK/bin/llvm-ar" rcs compat/libcompat.a compat/compat.o compat/png.o

libraries=(
  "-L$wasm/compat" -lcompat
  -lsetjmp
  -lwasi-emulated-signal
  -lwasi-emulated-process-clocks
  -lwasi-emulated-getpid
  -lwasi-emulated-mman
  -Wl,--wrap=png_set_longjmp_fn
  -Wl,--wrap=stat
  # The default of 64 KB is too small for programs that expect 8 MB.
  -Wl,-z,stack-size=1048576
)

# The libraries are in LDFLAGS, because configure would also use LIBS for the
# programs that run on this computer.
/src/texlive/configure "${options[@]}" \
  --build=x86_64-pc-linux-gnu \
  --host=wasm32-wasi \
  CC="$WASI_SDK/bin/clang" CXX="$WASI_SDK/bin/clang++" \
  AR="$WASI_SDK/bin/llvm-ar" RANLIB="$WASI_SDK/bin/llvm-ranlib" \
  NM="$WASI_SDK/bin/llvm-nm" STRIP="$WASI_SDK/bin/llvm-strip" \
  BUILDCC=gcc BUILDCXX=g++ BUILDCFLAGS=-O2 BUILDCPPFLAGS= BUILDLDFLAGS= \
  CFLAGS="${flags[*]}" \
  CXXFLAGS="${flags[*]} -fno-exceptions" \
  LDFLAGS="${libraries[*]}"
skip_unused_parts
make -j"$(nproc)"

mkdir -p /work/dist
for program in pdftex bibtex; do
  "$WASI_SDK/bin/llvm-strip" "texk/web2c/$program" -o "/work/dist/$program.wasm"
done

echo "$inputs" > "$build/inputs"
