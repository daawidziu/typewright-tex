# typewright-tex

`typewright-tex` compiles LaTeX in the browser and on a server.

It runs the real pdfTeX and BibTeX, compiled to WebAssembly, with the TeX packages of TeX Live 2026. A PDF is the same, byte for byte, as one from a normal TeX Live.

We build it for [Typewright](https://typewright.sh), an online LaTeX editor, and you're welcome to use it in your own projects too.

**This is an early version.** The API can change between releases, so read the release notes before you update.

## Get started

You need Bun 1.4.5 or later, Docker, and about 20 GB of disk space. The first build downloads 4.6 GB.

```bash
bun install
bun run build:engine
bun run build:store
bun run compile ~/thesis/main.tex
```

The last command writes `main.pdf` next to `main.tex`, together with the logs and the helper files.

## Documentation

- [The engine](docs/engine.md) explains how we build pdfTeX and BibTeX.
- [The store](docs/store.md) explains how we split TeX Live into small downloads.
- [The compiler](docs/compiler.md) explains which programs run, and how to read the problems in a document.
- [The browser](docs/browser.md) explains how to compile in a web page, and what the browser caches.
- [Release](docs/release.md) explains how to publish the store and `@typewright/tex`.

## License

Our code is under the [MIT license](LICENSE). pdfTeX, BibTeX, and the TeX packages have their own licenses. pdfTeX is under the GNU General Public License, version 2 or later, and this repo has the scripts that build it from the official source.
