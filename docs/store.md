# The store

The store has TeX Live as many small files, so that a browser downloads only what a document uses. It is online at `https://packages.typewright.sh`, and [Release](release.md) explains how to publish a new release there.

## Build it

[Build the engine](engine.md#build-it) first, which also downloads TeX Live. Then build the store and serve it:

```bash
bun run build:store
bun run serve:store
```

The first build takes about a minute and writes 1.1 GB to `.work/store`. Later builds take a few seconds, because they compress only what is new. Nothing goes online.

`bun run serve:store` serves the store at `http://localhost:8787`, where a web page can use it. That way, you can try a change before you publish it. The tests and `bun run compile` don't need this command, because they start their own server.

## Files in the store

| Path | Contents | Compressed size |
| --- | --- | --- |
| `releases/2026.1.json` | The checksums of the programs and the index | Under 1 KB |
| `engines/pdftex/<checksum>`, `engines/bibtex/<checksum>` | The programs | 0.5 MB together |
| `indexes/<checksum>` | The name, size, and place of every TeX file | 1 MB |
| `packages/amsmath/<checksum>` | One part of a TeX package | 0.14 MB on average, in 8,232 files |

`<checksum>` is the SHA-256 of the content before compression. Brotli compresses every file.

### Why files are named after their checksum

A file with a checksum in its name can never change, so a browser can keep it forever. When a TeX package changes, its new parts get new names, and the parts that stayed the same don't download again.

Only the release file has a fixed name. It names the index, and the index names every part, so one release fixes the content of everything. `src/store/releases` has a copy of each release file, and `@typewright/tex` uses that copy. Even somebody who can change the store therefore can't change what a release contains.

The compiler checks the checksum of each download before a program sees it. If the checksum is wrong, the compiler downloads the file once more, because the browser may have kept a damaged copy.

### Parts

A part has files of one TeX package, one directly after another. Most TeX packages fit into one part. A package larger than 0.5 MB gets several.

We chose 0.5 MB by measuring our test documents. With 1 MB, the template downloads almost twice as much. With 0.1 MB, a paper needs up to twice as many downloads, and pdfTeX waits for each one before it can ask for the next.

The package `installation` doesn't come from TeX Live. It has the files that TeX Live's own installer would make: the settings, the list of all fonts, and the format. Every compile needs them, so `openStore` downloads this package together with the programs and the index.

### Index

TeX often looks for files that don't exist. The index lists every file, so the compiler can answer without a download. The compiler also makes `ls-R`, TeX's own list of files, from the index.

## What we leave out

The store has 155,574 TeX files, 2.5 GB before compression. They come from the folders where pdfTeX and BibTeX look for files. We leave out:

- documentation and sources
- files that only other programs use, such as the sources for Metafont
- OpenType and TrueType fonts that no font map of pdfTeX names, because only XeTeX and LuaTeX use them

The missing fonts cause one difference from a normal TeX Live. If a document adds one of them to pdfTeX itself, with `\pdfmapline`, pdfTeX doesn't find the font. No TeX package in TeX Live does that.

## Releases

A release has the name of the official TeX Live version, such as `2026.1`. If we have to fix something in it, we publish the fix as `2026.1-2`. A release that is online never changes.

The same engine and the same TeX Live always give the same release. If `bun run build:store` changes a file in `src/store/releases`, the content of the store has changed.
