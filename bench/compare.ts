/**
 * Compiles every document with the real latexmk and with our compiler. Both
 * have to run the same programs in the same order and write the same files,
 * byte for byte. If a document has no PDF, the result says so, because two
 * failed compiles can be the same too.
 *
 * latexmk runs BibTeX again after any change in an .aux file. We do that only
 * after a change in the citations, so the comparison ignores how often BibTeX
 * runs.
 *
 * The documents are the ones in tests/fixtures and the papers that
 * fetch-papers.ts has downloaded. The results stay in .work/compare.
 *
 *   bun run compare               all documents
 *   bun run compare <name> …      only these
 */
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

import { compile } from "../src/build/compile";
import { openFolder } from "../src/node/open-folder";
import { openLocalStore } from "../store/open-local-store";
import { papers } from "./papers";

/** The date of the TeX packages, 1 March 2026, as in latexmk.sh. */
const DATE = new Date("2026-03-01T00:00:00Z");
const AT_THE_SAME_TIME = 6;

/**
 * After an error in BibTeX, latexmk continues only with -f. We always continue,
 * because the reference list still has the other sources.
 */
const BIBTEX_ERRORS = new Set(["broken-bib", "broken-bst"]);

const root = new URL("..", import.meta.url).pathname;
const results = `${root}.work/compare`;

const findDocuments = async () => {
  const fixtures = await readdir(`${root}tests/fixtures`);
  return [
    ...fixtures.map((name) => ({
      folder: `${root}tests/fixtures/${name}`,
      main: "main.tex",
      name,
    })),
    ...papers.map(({ main, name }) => ({
      folder: `${root}.work/papers/${name}`,
      main,
      name,
    })),
  ].filter(({ folder }) => existsSync(folder));
};

type Document = Awaited<ReturnType<typeof findDocuments>>[number];

/** Runs latexmk in the container, and returns which programs it ran. */
const runLatexmk = async (name: string, main: string): Promise<string[]> => {
  const options = BIBTEX_ERRORS.has(name) ? ["-f"] : [];
  const output =
    await Bun.$`${root}scripts/container.sh bench/latexmk.sh /work/compare/${name}/latexmk ${main} ${options} 2>&1`
      .nothrow()
      .text();
  await Bun.write(`${results}/${name}/latexmk.txt`, output);
  return [
    ...output.matchAll(/^Run number \d+ of rule '(?<program>\w+)/gmu),
  ].map(({ groups }) => groups?.program ?? "");
};

/** The steps, without the repeated runs of BibTeX. */
const withoutRepeats = (steps: string[]): string =>
  steps
    .filter((step, index) => step !== "bibtex" || steps.indexOf(step) === index)
    .join(" ");

/**
 * The content of a document's SyncTeX file, without the parts that depend on
 * the folder. Those are the full path of each file, and lines with the number
 * of bytes since the last such line.
 */
const readSyncTex = async (folder: string): Promise<string | undefined> => {
  const files = await readdir(folder);
  const file = files.find((entry) => entry.endsWith(".synctex.gz"));
  if (file === undefined) {
    return undefined;
  }
  return gunzipSync(await readFile(`${folder}/${file}`))
    .toString("latin1")
    .replaceAll(/^(?<input>Input:\d+:).*\/\.\//gmu, "$<input>")
    .replaceAll(/^!\d+$/gmu, "!");
};

const compare = async ({ folder, main, name }: Document): Promise<boolean> => {
  const place = `${results}/${name}`;
  await rm(place, { force: true, recursive: true });
  await mkdir(place, { recursive: true });
  await cp(folder, `${place}/latexmk`, { recursive: true });
  await cp(folder, `${place}/ours`, { recursive: true });

  const expected = await runLatexmk(name, main);
  const { files, runs } = await compile({
    date: DATE,
    main,
    project: openFolder(folder),
    texLive: await openLocalStore(),
  });
  await Promise.all(
    [...files].map(
      async ([path, content]) =>
        await Bun.write(`${place}/ours/${path}`, content)
    )
  );

  const steps = runs.map(({ program }) => program);
  // The first two are latexmk's own notes. readSyncTex compares the last one.
  const ignored = ["-x", "*.fdb_latexmk", "-x", "*.fls", "-x", "*.synctex*"];
  const { exitCode, stdout } = await Bun.$`diff -rq ${ignored} latexmk ours`
    .cwd(place)
    .nothrow()
    .quiet();
  const hasSameSteps = withoutRepeats(steps) === withoutRepeats(expected);
  const hasSameSyncTex =
    (await readSyncTex(`${place}/latexmk`)) ===
    (await readSyncTex(`${place}/ours`));
  const isSame = exitCode === 0 && hasSameSteps && hasSameSyncTex;
  const hasPdf = [...files.keys()].some((path) => path.endsWith(".pdf"));
  console.log(
    isSame ? "same     " : "DIFFERENT",
    name.padEnd(20),
    ...steps,
    hasPdf ? "" : "(no PDF)"
  );
  if (!hasSameSteps) {
    console.log(" ".repeat(9), "latexmk:".padEnd(20), ...expected);
  }
  if (!hasSameSyncTex) {
    console.log("The SyncTeX files differ");
  }
  if (exitCode !== 0) {
    console.log(stdout.toString().trimEnd());
  }
  return isSame;
};

const names = process.argv.slice(2);
const all = await findDocuments();
const documents = all.filter(
  ({ name }) => names.length === 0 || names.includes(name)
);
const [first] = documents;

if (first === undefined) {
  console.error("There is no document with this name.");
  process.exitCode = 1;
} else if (documents.length === 1) {
  process.exitCode = (await compare(first)) ? 0 : 1;
} else {
  // Our compiler keeps one processor busy, so each document gets its own
  // process.
  const waiting = documents.map(({ name }) => name);
  const compareNext = async (): Promise<void> => {
    const name = waiting.shift();
    if (name === undefined) {
      return;
    }
    const child = Bun.spawn(["bun", import.meta.path, name], {
      stderr: "inherit",
      stdout: "inherit",
    });
    if ((await child.exited) !== 0) {
      process.exitCode = 1;
    }
    await compareNext();
  };
  await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, compareNext));
}
