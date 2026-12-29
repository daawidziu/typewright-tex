# AGENTS.md

This file provides guidance for coding agents working in this repository.

`typewright-tex` compiles LaTeX in a browser and on a server. It publishes `@typewright/tex`, which [Typewright](https://typewright.sh), an online LaTeX editor, uses. Other projects can use it too.

## Docs

Read the guide for the part that you change:

- [The engine](docs/engine.md) explains how we build pdfTeX and BibTeX.
- [The store](docs/store.md) explains how we split TeX Live into small downloads.
- [The compiler](docs/compiler.md) explains how a document compiles.
- [The browser](docs/browser.md) explains the worker and the cache.
- [Release](docs/release.md) explains how to publish the store and `@typewright/tex`.

## Commands

```bash
bun install           # Install dependencies
bun run build:engine  # Build the engine, TeX Live, and the format. Needs Docker
bun run build:store   # Build the store from the engine and TeX Live
bun run build:package # Pack @typewright/tex
bun run serve:store   # Serve the store at http://localhost:8787
bun run check:store   # Check a store: bun run check:store http://localhost:8787
bun run upload:store  # Show which files are missing online. --yes uploads them
bun run compile       # Compile a document: bun run compile ~/thesis/main.tex
bun run test          # Run the tests. Some need the store
bun run test:browsers # Run the tests in Chromium, Firefox, and WebKit
bun run papers        # Download the test papers from arXiv
bun run compare       # Compare our compiler with the real latexmk
bun run check         # Check linting and formatting
bun run fix           # Apply lint fixes and formatting
bun run check-types   # Check TypeScript types
```

## Rules

- **Don't change TeX's programs.** Build pdfTeX and BibTeX from the official source, without patches. If WebAssembly lacks something that they need, add it to `engine/wasi`.
- **Keep every PDF the same as with TeX Live, byte for byte.** After a change to the engine, the store, or the compiler, run `bun run build:store` and `bun run compare`. The second one must report `same` for every document.
- **Close every IndexedDB transaction before a program runs.** Safari can't always end a worker, and an open transaction would block the next one. [Stop a compile](docs/browser.md#stop-a-compile) has the details.
- **Give every download a checksum** in `versions.env`.
- **Keep built files out of git.** Scripts write only to `.work`, except that `bun run build:store` also updates `src/store/releases`.
- **Ask before anything goes online.** Get a clear yes before you run `upload:store --yes`, push a commit, or push a tag. A tag creates a GitHub release.
- **Never change a TeX Live release that is online.** Publish a fix as a new release, such as `2026.1-2`.
- **Follow the code style.** Use kebab-case filenames, strict TypeScript, type-only imports, and named exports. Ultracite is the authority on linting and formatting.
