# The tools that build the engine, and the source of TeX Live's programs.
# versions.env has the checksum of each download.
ARG DEBIAN_IMAGE
FROM ${DEBIAN_IMAGE}

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bison build-essential ca-certificates curl flex perl xz-utils \
 && rm -rf /var/lib/apt/lists/*

COPY engine/download.sh /usr/local/bin/download

ARG WASI_SDK_VERSION WASI_SDK_SHA256
RUN download /opt/wasi-sdk "${WASI_SDK_SHA256}" \
      "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_SDK_VERSION}/wasi-sdk-${WASI_SDK_VERSION}.0-x86_64-linux.tar.gz"

ARG WASMTIME_VERSION WASMTIME_SHA256
RUN download /opt/wasmtime "${WASMTIME_SHA256}" \
      "https://github.com/bytecodealliance/wasmtime/releases/download/v${WASMTIME_VERSION}/wasmtime-v${WASMTIME_VERSION}-x86_64-linux.tar.xz"

ARG TEXLIVE_SOURCE_COMMIT TEXLIVE_SOURCE_SHA256
RUN download /src/texlive "${TEXLIVE_SOURCE_SHA256}" \
      "https://github.com/TeX-Live/texlive-source/archive/${TEXLIVE_SOURCE_COMMIT}.tar.gz"

ENV WASI_SDK=/opt/wasi-sdk
ENV PATH=/opt/wasmtime:${PATH}
