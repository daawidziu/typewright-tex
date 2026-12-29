# The engine

The engine is pdfTeX and BibTeX, compiled to WebAssembly from [TeX Live's source](https://github.com/TeX-Live/texlive-source). We don't change their code, so a document behaves as it does in a normal TeX Live.

## Build it

You need Bun, Docker, and about 20 GB of disk space. The first build downloads 4.6 GB.

```bash
bun install
bun run build:engine
```

Then [build the store](store.md#build-it), because the compiler loads the engine from there.

The build writes everything to `.work`, which git ignores:

| Folder | Contents |
| --- | --- |
| `.work/dist` | The result: `pdftex.wasm`, `bibtex.wasm`, and the format `pdflatex.fmt` |
| `.work/texlive` | TeX Live, without documentation and sources |
| `.work/downloads` | The official TeX Live archives |
| `.work/build` | Compiled files |

## Compare it with TeX Live

After each change to the engine, build the store again and run the comparison:

```bash
bun run build:store
bun run papers
bun run compare
```

`bun run papers` downloads 13 papers from arXiv. `bun run compare` compiles them and the documents in `tests/fixtures`, once with the normal TeX Live and once with our engine. It compares every file that the programs write, and it must report `same` for every document. [Test the compiler](compiler.md#test-it) describes the comparison in detail.

## How the build works

`scripts/build-engine.sh` runs these steps. Steps 3 to 5 run in a container that has no network connection.

1. **Container.** `engine/Dockerfile` installs wasi-sdk, which compiles C to WebAssembly, and wasmtime, which runs WebAssembly outside a browser. It also downloads the source of TeX Live's programs.
2. **Downloads.** `texlive/download.sh` downloads the official TeX Live archives.
3. **Programs.** `engine/build.sh` builds pdfTeX and BibTeX twice, as normal programs and as WebAssembly. The WebAssembly build runs some of the normal programs, and `bun run compare` needs the normal ones too.
4. **Installation.** `texlive/install.sh` checks the archives and unpacks them. It also makes what TeX Live's own installer makes at the end: the list of all files, the list of all fonts, and the format of the normal pdfTeX.
5. **Format.** `engine/format.sh` loads LaTeX in our pdfTeX and saves its memory as `pdflatex.fmt`. A compile starts from that file. Only the program that made a format can read it, so each new `pdftex.wasm` needs a new format.

## Versions

`versions.env` has every version, with the checksum of each download. The checksums of the TeX Live archives are the official ones, which TeX Live signs.

The programs are a few weeks newer than the TeX packages. We build the programs from the tag `texlive-2026.1`, and the TeX packages are those of the official release of 1 March 2026.

## What WebAssembly lacks

We compile for WASI, a small set of system functions for WebAssembly. pdfTeX expects more than WASI has, so `engine/wasi` adds the rest:

| Missing | What we do |
| --- | --- |
| Functions that start other programs, such as `system` and `fork` | Each one fails, as on a computer that doesn't allow it |
| Users and the system log | There are no users, and log messages are discarded |
| File permissions | Every file is readable and executable. Otherwise pdfTeX doesn't find its own program |
| The folder where a program starts | The program first changes to the folder in `PWD` |
| A jump into a function that has already returned | pdfTeX does this after an error in a PNG file. We stop it there, with the same error message |

BibTeX uses `setjmp` for its errors. wasi-sdk builds `setjmp` with WebAssembly's standard exceptions, which work in Chromium, Firefox, WebKit, Bun, and Node.

## What the programs need when they run

If you run the programs yourself, give them this environment. `engine/wasm.sh` does it with wasmtime, and `src/build/compile.ts` does it for the compiler.

- TeX Live is at `/usr/local/texlive/2026`, and the program can see every folder on the way to it.
- `PATH` contains `/usr/local/texlive/2026/bin/x86_64-linux`. That folder has a file with the name of the program, from which pdfTeX finds everything else. The file can be empty.
- `PWD` is the folder of the document.
- `/dev/null` exists when `engine/format.sh` makes the format. LaTeX looks for it to find out whether it runs on Unix.
- `SOURCE_DATE_EPOCH` and `FORCE_SOURCE_DATE` are optional. They fix the date, so that two builds of the same format are identical.
