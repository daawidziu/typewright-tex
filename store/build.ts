/**
 * Makes the store in .work/store: TeX Live in small parts, the index, the
 * programs, and the release file. Nothing goes online.
 *
 * The first run compresses 2.5 GB. Later runs compress only what is new.
 *
 *   bun run build:store
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gunzipSync } from "node:zlib";

import { checksumOf } from "../src/store/download";
import type { Release, ReleaseName } from "../src/store/release";
import { newestRelease, storePaths } from "../src/store/release";
import type { Part, StoreIndex } from "../src/store/store-index";
import { INSTALLATION } from "../src/store/store-index";
import { createParts, describePart } from "./create-parts";
import { findTexFiles } from "./tex-files";

const AT_THE_SAME_TIME = 12;

const FORMAT = "texmf-var/web2c/pdftex/pdflatex.fmt";
const INSTALLED_FILES = [
  "texmf.cnf",
  "texmf-var/fonts/map/pdftex/updmap/pdftex.map",
  FORMAT,
];

export interface BuildOptions {
  name: ReleaseName;
  /** The folder of TeX Live, from `bun run build:engine`. */
  texLive: string;
  /** The folder with our programs and the format. */
  engine: string;
  /** The folder for the result. */
  store: string;
}

/**
 * Brotli's best quality takes 20 times as long as this one. It makes TeX
 * packages only 3% smaller, but the format 16%. So only the files that every
 * compile needs get the best quality.
 */
const FAST = 9;
const BEST = constants.BROTLI_MAX_QUALITY;

const compress = async (
  content: Uint8Array,
  quality: number
): Promise<Uint8Array> =>
  await promisify(brotliCompress)(content, {
    params: { [constants.BROTLI_PARAM_QUALITY]: quality },
  });

/**
 * Writes a file. If this stops in the middle, it leaves no half file at the
 * path.
 */
const write = async (file: string, content: Uint8Array): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.new`, content);
  await rename(`${file}.new`, file);
};

export const buildStore = async ({
  engine,
  name,
  store,
  texLive,
}: BuildOptions): Promise<Release> => {
  /** Adds a file to the store, and returns its checksum. */
  const add = async (
    content: Uint8Array<ArrayBuffer>,
    place: (checksum: string) => string,
    quality = BEST
  ): Promise<string> => {
    const checksum = await checksumOf(content);
    const file = path.join(store, place(checksum));
    if (!existsSync(file)) {
      await write(file, await compress(content, quality));
    }
    return checksum;
  };

  // TeX saves the format as a gzip file, but it can also read it unpacked.
  // Brotli compresses it better than gzip, which makes the download a third
  // smaller.
  const format = gunzipSync(await readFile(`${engine}/pdflatex.fmt`));
  const read = async (file: string) =>
    file === FORMAT ? format : await readFile(path.join(texLive, file));

  const installedFiles = await Promise.all(
    INSTALLED_FILES.map(async (file) => {
      const content = await read(file);
      return { package: INSTALLATION, path: file, size: content.length };
    })
  );
  const newParts = createParts([...findTexFiles(texLive), ...installedFiles]);

  const parts: Part[] = [];
  const waiting = newParts.entries();
  const addParts = async (): Promise<void> => {
    for (const [index, part] of waiting) {
      // oxlint-disable-next-line no-await-in-loop -- One part after another.
      const contents = await Promise.all(
        part.files.map(async (file) => await read(file.path))
      );
      const place = (checksum: string) =>
        storePaths.package(part.package, checksum);
      // oxlint-disable-next-line no-await-in-loop -- One part after another.
      const checksum = await add(
        Buffer.concat(contents),
        place,
        part.package === INSTALLATION ? BEST : FAST
      );
      parts[index] = describePart(part, checksum);
    }
  };
  await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, addParts));

  const index: StoreIndex = { parts };
  const encoder = new TextEncoder();
  const addProgram = async (program: keyof Release["engines"]) =>
    await add(await readFile(`${engine}/${program}.wasm`), (checksum) =>
      storePaths.engine(program, checksum)
    );
  const release: Release = {
    engines: {
      bibtex: await addProgram("bibtex"),
      pdftex: await addProgram("pdftex"),
    },
    index: await add(encoder.encode(JSON.stringify(index)), storePaths.index),
  };
  await write(
    path.join(store, storePaths.release(name)),
    await compress(encoder.encode(JSON.stringify(release)), BEST)
  );
  return release;
};

if (import.meta.main) {
  const root = new URL("..", import.meta.url).pathname;
  const release = await buildStore({
    engine: `${root}.work/dist`,
    name: newestRelease,
    store: `${root}.work/store`,
    texLive: `${root}.work/texlive/2026`,
  });
  // This copy is in git, so git shows when a release has changed.
  const copy = `${root}src/store/${storePaths.release(newestRelease)}`;
  await writeFile(copy, `${JSON.stringify(release, undefined, 2)}\n`);
  console.log(`Built ${newestRelease}:`, release);
}
