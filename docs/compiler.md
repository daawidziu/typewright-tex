# The compiler

The compiler turns a project into a PDF. Like `latexmk`, it runs pdfTeX and BibTeX as often as the document needs. It is plain TypeScript, so the same code runs in [a web page](browser.md) and [on a server](#compile-on-a-server).

## Try it

[Build the engine](engine.md#build-it) and [the store](store.md#build-it) first. Then compile a document from your computer:

```bash
bun run compile ~/thesis/main.tex
```

The project is the folder of the main file. The PDF, the logs, and the helper files go into the same folder.

## Compile a project

`compile` is in `src/build/compile.ts`. The browser and a server both call it.

```ts
const texLive = await openStore(
  "https://packages.typewright.sh",
  releases["2026.1"]
);
const { files, runs, packages } = await compile({
  texLive,
  project,
  main: "main.tex",
});
```

It takes these options:

- `texLive` is a TeX Live release from [the store](store.md). You can use one for many compiles.
- `project` is a folder, which the compiler reads and never changes. `createFolder` makes one from a list of files, each with a `path`, a `size`, and a `load` function. `openFolder` opens one from the disk.
- `main` is the path of the main file in the project.
- `date` is the date that `\today` prints, in UTC. The default is now.

The result has three parts:

- `files` has everything that the programs wrote: the PDF, the logs, the SyncTeX file, and the helper files. It leaves out helper files that are the same as before.
- `runs` has each program that ran, with its exit code and its time.
- `packages` has the names of the TeX packages that the document used.

A mistake in the document doesn't make `compile` throw. The result then has the logs, and often a PDF too. `compile` throws only if the main file doesn't exist, a file can't load, or a program can't do its work.

### Helper files

LaTeX and BibTeX write helper files such as `main.aux` and `main.bbl`, which hold the references for the next run. Save them with the project and pass them to the next compile, which then needs fewer runs.

`isOutputFile`, from `@typewright/tex`, tells you by the ending of a path whether a compile writes such files. It returns `true` for logs, SyncTeX files, and helper files. For a PDF it returns `false`, because a figure can be a PDF too.

### SyncTeX

Each PDF comes with a file such as `main.synctex.gz`. It connects each place in the PDF to a line of the source, so that a viewer can jump between the two. Typewright doesn't read it yet.

In a SyncTeX file, the project is the folder `/project`. The path of `chapters/one.tex` is `/project/./chapters/one.tex`.

### Files load when TeX opens them

Each file in a project has a size and a `load` function. The compiler calls `load` when a program opens the file for the first time, so it never loads a figure that nothing uses.

`load` can return a promise, for example for a download. The program then waits with JSPI, the part of WebAssembly that lets a program wait for a promise. Without JSPI, `load` has to return the content at once.

## Compile on a server

`@typewright/tex/node` compiles with files on the disk. First copy a TeX Live release from the store into a folder:

```ts
import { listReleaseFiles, releases } from "@typewright/tex/node";

const release = releases["2026.1"];
const files = await listReleaseFiles("https://packages.typewright.sh", release);
```

Each file has a `path`, a `size`, and a `load` function, which downloads the file and checks its checksum. Write the content of each file to its path in your folder. That is about 1.1 GB to download and 2.5 GB on the disk. After that, a compile needs no network:

```ts
import { compile, openFolder, openUnpackedStore } from "@typewright/tex/node";

const { files } = await compile({
  texLive: openUnpackedStore("/srv/texlive", release),
  project: openFolder("/srv/thesis"),
  main: "main.tex",
});
```

`openUnpackedStore` reads only the files that TeX opens, so it needs little memory. `load` returns the content at once, so the server doesn't need JSPI.

## Which programs run

1. If the project has the helper files of an earlier compile, BibTeX runs first. After a change in a `.bib` file, the document then needs only one run of pdfTeX.
2. pdfTeX runs.
3. BibTeX runs for each reference list that pdfTeX looked for, if the citations or the `.bib` files have changed.
4. If a file that pdfTeX read has changed since, pdfTeX runs again and step 3 repeats. pdfTeX runs at most 5 times.

BibTeX runs even if a document with a bibliography has no citations. The PDF then has an empty list.

If a project has a `.bbl` file but not its `.bib` file, BibTeX doesn't run and the compiler keeps the list. Many papers from arXiv are like this.

### After an error

After an error, pdfTeX runs again only if the reference list has changed or an old helper file may have caused the error. In most cases, a damaged helper file therefore repairs itself.

There is one exception, which `latexmk` has too. If an old helper file causes 100 errors, pdfTeX stops before it can write a new one. This can happen after you remove a TeX package whose commands are in `main.aux`. To compile again, delete the helper file.

In the first PDF of a document with an error, references can be missing. The next compile adds them. `latexmk` does the same.

### Differences from latexmk

The compiler runs the same programs in the same order as `latexmk` and writes the same files, with these exceptions:

|  | `latexmk` | Our compiler |
| --- | --- | --- |
| BibTeX runs again | After any change in the `.aux` file | Only after a change that BibTeX reads, such as a new citation |
| BibTeX reports an error | It stops, unless you use `-f` | It continues, because the list still has the other sources |
| The document has citations, but no `.bib` file and no list | BibTeX doesn't run | BibTeX runs, so that its log names the missing file |

### Differences from TeX Live's settings

- **Long lines in the log.** pdfTeX normally breaks lines after 79 characters. We set `max_print_line` to 10000, so that each message stays on one line.
- **Macros that call each other.** TeX Live allows a depth of 10000, and we set `expand_depth` to 1000. In Chrome the call stack is full after about 2500, and TeX then can't report where an endless loop is. All our test documents need less than 250.
- **The date.** `\today` is in UTC.

## Read the problems

`readProblems`, from `@typewright/tex`, finds the problems in the logs of a compile:

```ts
const problems = readProblems({ log, bibliographyLog });
```

`log` is the text of `main.log`, and `bibliographyLog` is the text of `main.blg`. The result has every error, warning, and layout problem, such as a line that is too wide. An exact repeat appears only once.

Each `message` has the words of the log. A problem has a `file` and a `line` only if the log names them:

- An error of pdfTeX usually has both.
- A warning of pdfTeX often has a line. Its file is the one that pdfTeX was reading at that moment, which can be a helper file such as `main.aux`.
- A warning of BibTeX often has neither.

BibTeX reports a bibliography without citations as an error. We return it as a warning, as `latexmk` does, because the PDF is fine.

## Test it

```bash
bun run test
bun run papers
bun run compare
```

`bun run test` compiles small documents, for example one for each kind of mistake. Tests that compile need the store. GitHub's checks don't have it, so they skip these tests. The browsers have [their own tests](browser.md#test-it).

`bun run papers` downloads 13 papers from arXiv. `bun run compare` compiles them and the documents in `tests/fixtures`, once with the real `latexmk` and once with our compiler. Both must run the same programs in the same order and write the same files, byte for byte. If neither makes a PDF, the output says so.
