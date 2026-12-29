/**
 * Checks a store that is online: whether a web page can read it, whether
 * browsers and Cloudflare keep the files, and whether a document compiles.
 *
 *   bun run check:store https://packages.typewright.sh
 */
import { compile } from "../src/build/compile";
import { createFolder } from "../src/engine/folder";
import { openStore } from "../src/store/open-store";
import { newestRelease, releases, storePaths } from "../src/store/release";

const [address = "http://localhost:8787"] = process.argv.slice(2);
const { engines, index } = releases[newestRelease];

let hasFailed = false;
const report = (name: string, problems: string[]): void => {
  hasFailed ||= problems.length > 0;
  console.log(`${problems.length === 0 ? "ok    " : "failed"}  ${name}`);
  for (const problem of problems) {
    console.log(`        ${problem}`);
  }
};

const YEAR = 31_536_000;

const checkHeaders = async (path: string) => {
  // Not HEAD: Cloudflare doesn't cache it, so its answer has no cache-control.
  const { body, headers, status } = await fetch(`${address}/${path}`, {
    headers: { "accept-encoding": "br", origin: "https://example.com" },
  });
  await body?.cancel();
  const problems: string[] = [];
  if (status !== 200) {
    problems.push(`The status is ${status}`);
  }
  if (headers.get("access-control-allow-origin") !== "*") {
    problems.push("A web page can't read it: access-control-allow-origin");
  }
  if (headers.get("content-encoding") !== "br") {
    problems.push("It isn't compressed with Brotli");
  }
  const age = /max-age=(?<seconds>\d+)/u.exec(
    headers.get("cache-control") ?? ""
  )?.groups?.seconds;
  if (Number(age ?? 0) < YEAR) {
    problems.push("A browser doesn't keep it for a year: cache-control");
  }
  report(path, problems);
};

await checkHeaders(storePaths.release(newestRelease));
await checkHeaders(storePaths.index(index));
await checkHeaders(storePaths.engine("pdftex", engines.pdftex));

const text = new TextEncoder().encode(
  String.raw`\documentclass{article}\usepackage{amsmath}\begin{document}$\text{Hello}$\end{document}`
);
try {
  const { files } = await compile({
    main: "main.tex",
    project: createFolder([
      { load: () => text, path: "main.tex", size: text.length },
    ]),
    texLive: await openStore(address, releases[newestRelease]),
  });
  report("a document", files.has("main.pdf") ? [] : ["There is no PDF"]);
} catch (error) {
  report("a document", [String(error)]);
}
process.exitCode = hasFailed ? 1 : 0;
