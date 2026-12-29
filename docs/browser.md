# The browser

`@typewright/tex/browser` compiles a project in a web page. [The compiler](compiler.md) runs in a worker, so the page never freezes. While pdfTeX runs, the worker downloads the TeX packages that it needs from [the store](store.md) and caches them.

It needs Chrome 137, Edge 137, Firefox 153, or Safari 27, or a later version. Older browsers don't have JSPI, which lets pdfTeX wait for a download.

## Compile a project

In a Vite app, first add `optimizeDeps: { exclude: ["@typewright/tex"] }` to the config. Without it, the development server doesn't find the worker.

```ts
import { createCompiler } from "@typewright/tex/browser";

const compiler = createCompiler({
  release: "2026.1",
  store: "https://packages.typewright.sh",
});

const { files } = await compiler.compile({
  project: [{ path: "main.tex", size, load }],
  main: "main.tex",
  signal,
});
```

`compile` takes these options:

- `project` is a list of the project's files, with the helper files of the last compile. The compiler calls `load` only when pdfTeX opens a file. Don't change the files while a compile runs.
- `main` is the path of the main file.
- `date` is the date that `\today` prints, in UTC. The default is now.
- `signal` stops the compile when you abort it.

The result is the same as [in the compiler](compiler.md#compile-a-project). A mistake in the document gives a normal result with logs. `compile` throws if it can't compile at all, because a file or a TeX package didn't load, the browser is too old, or you stopped it. You can call it again after that.

One compile runs at a time. If you start another, it waits.

The API has three more functions:

- `isSupported()` tells you whether the browser is new enough.
- `compiler.prepare()` downloads what every compile needs: the programs, the index, and the format. If you don't call it, the first compile does the same.
- `compiler.close()` stops everything and ends the worker. You can't use the compiler after that.

### Stop a compile

To stop a compile, abort its `signal`. The page then ends the worker. The next compile starts a new worker, which finds the TeX packages in the cache.

**In Safari, an endless loop continues after you stop it.** WebKit can end a worker only when its WebAssembly program calls JavaScript. pdfTeX does that whenever it opens or writes a file, so a normal document stops soon. A macro that calls itself forever does neither, and it keeps one processor busy until the page closes.

The next compile still works, because the cache never has an open transaction while a program runs. We saw this in Playwright's WebKit 27.2 and haven't tested a real Safari yet.

## The cache

The worker looks for a TeX package in memory, then in the cache, and then in the store. The cache is the IndexedDB database `typewright-tex`. All projects and all TeX Live releases share it, because each file is named after its checksum.

- **It keeps up to 1 GB.** After each compile, the worker marks everything that this page used as used now. If the cache is too large, the worker deletes what has been unused for longest. It never deletes what this page uses.
- **A compile works without it.** If the browser refuses to store a file or deletes the cache, the worker downloads the files again.
- **It works offline.** A document compiles without a connection if the cache has everything that the document uses.

## How long it takes

We measured these times in Chromium on 2026-12-28, with a simulated connection to the store. Each time is for the first compile after the page opens. The template downloads 8 MB in total, and the largest test papers download 12 MB.

|  | Template | Attention | BERT | LLM survey |
| --- | --- | --- | --- | --- |
| Empty cache, 50 Mbit/s and 30 ms delay | 4.2 s | 6.6 s | 8.5 s | 18.7 s |
| Empty cache, 20 Mbit/s and 100 ms delay | 8.7 s | 12.8 s | 16.5 s | 29.0 s |
| Full cache | 1.4 s | 3.1 s | 3.9 s | 13.3 s |

## Test it

[Build the store](store.md#build-it) first. Then install the browsers and run the tests:

```bash
bunx playwright install chromium firefox webkit
bunx playwright install-deps webkit
bun run test:browsers
```

The second command asks for your password, because it installs system libraries for WebKit.

GitHub's checks don't run these tests, because they have no store.
