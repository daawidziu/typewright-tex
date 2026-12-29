/**
 * Downloads the papers in papers.ts from arXiv to .work/papers. It skips papers
 * that are already there.
 */
import { readdir } from "node:fs/promises";

import { papers } from "./papers";

const PAUSE_IN_MS = 5000;

const folder = new URL("../.work/papers/", import.meta.url).pathname;

const download = async (name: string, id: string, main: string) => {
  const response = await fetch(`https://arxiv.org/e-print/${id}`);
  if (!response.ok) {
    throw new Error(`arXiv answered ${response.status} for ${name}`);
  }
  const bytes = Bun.gunzipSync(await response.arrayBuffer());
  // If a paper has only one file, arXiv sends it without an archive.
  const isArchive =
    new TextDecoder().decode(bytes.subarray(257, 262)) === "ustar";
  await (isArchive
    ? new Bun.Archive(bytes).extract(`${folder}${name}`)
    : Bun.write(`${folder}${name}/${main}`, bytes));
};

const existing = new Set(await readdir(folder).catch(() => []));

for (const { id, main, name } of papers) {
  if (existing.has(name)) {
    continue;
  }
  // oxlint-disable-next-line no-await-in-loop -- arXiv wants one download at a time.
  await download(name, id, main);
  console.log(`${name}: ${id}`);
  // oxlint-disable-next-line no-await-in-loop -- arXiv wants a pause between downloads.
  await Bun.sleep(PAUSE_IN_MS);
}
