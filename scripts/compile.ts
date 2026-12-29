/**
 * Compiles a document on this computer, to try the compiler. The PDF, the logs,
 * and the helper files go next to the main file, as with latexmk.
 *
 *   bun run compile ~/thesis/main.tex
 */
import path from "node:path";

import { compile } from "../src/build/compile";
import { readProblems } from "../src/index";
import { openFolder } from "../src/node/open-folder";
import { openLocalStore } from "../store/open-local-store";

const [file] = process.argv.slice(2);
if (file === undefined) {
  console.error("Usage: bun run compile <main.tex>");
  process.exit(1);
}

const folder = path.dirname(path.resolve(file));
const main = path.basename(file);
const { files, runs } = await compile({
  main,
  project: openFolder(folder),
  texLive: await openLocalStore(),
});
await Promise.all(
  [...files].map(
    async ([name, content]) => await Bun.write(path.join(folder, name), content)
  )
);

const { name: job } = path.parse(main);
const decoder = new TextDecoder();
const problems = readProblems({
  bibliographyLog: decoder.decode(files.get(`${job}.blg`)),
  log: decoder.decode(files.get(`${job}.log`)),
});
for (const { file: place = "", level, line, message } of problems) {
  const position = line === undefined ? place : `${place}:${line}`;
  console.log(level.padEnd(8), position.padEnd(24), message);
}
for (const { milliseconds, program } of runs) {
  console.log(program.padEnd(8), `${(milliseconds / 1000).toFixed(1)} s`);
}
console.log("Wrote", [...files.keys()].toSorted().join(", "));

if (problems.some(({ level }) => level === "error")) {
  process.exitCode = 1;
}
