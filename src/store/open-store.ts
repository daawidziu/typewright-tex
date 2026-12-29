import type { TexLive } from "../build/compile";
import { download } from "./download";
import type { Release } from "./release";
import { storePaths } from "./release";
import type { LoadContent, Part, StoreIndex } from "./store-index";
import { INSTALLATION, openIndex } from "./store-index";

/** A cache for downloads, by checksum. */
export interface StoreCache {
  read: (checksum: string) => Promise<Uint8Array<ArrayBuffer> | undefined>;
  /**
   * This never throws. If the cache doesn't keep a file, it downloads again.
   */
  write: (checksum: string, content: Uint8Array<ArrayBuffer>) => Promise<void>;
}

export interface StoreOptions {
  cache?: StoreCache;
}

/**
 * Opens a TeX Live release in the store. This downloads what every compile
 * needs. Each other part downloads when a program opens one of its files, and
 * then stays in memory.
 */
export const openStore = async (
  address: string,
  release: Release,
  { cache }: StoreOptions = {}
): Promise<TexLive> => {
  const get = async (path: string, checksum: string) => {
    const known = await cache?.read(checksum);
    if (known !== undefined) {
      return known;
    }
    const content = await download(`${address}/${path}`, checksum);
    await cache?.write(checksum, content);
    return content;
  };
  const loadProgram = async (name: keyof Release["engines"]) => {
    const checksum = release.engines[name];
    const content = await get(storePaths.engine(name, checksum), checksum);
    return await WebAssembly.compile(content);
  };

  const parts = new Map<string, Uint8Array | Promise<Uint8Array>>();
  const getPart = async ({ checksum, package: name }: Part) => {
    try {
      const content = await get(storePaths.package(name, checksum), checksum);
      parts.set(checksum, content);
      return content;
    } catch (error) {
      // The next compile tries again.
      parts.delete(checksum);
      throw error;
    }
  };
  const loadPart = (part: Part): ReturnType<LoadContent> => {
    const content = parts.get(part.checksum) ?? getPart(part);
    parts.set(part.checksum, content);
    return content;
  };

  const loadContent: LoadContent = (
    part,
    start,
    end
  ): ReturnType<LoadContent> => {
    const loaded = loadPart(part);
    return loaded instanceof Uint8Array
      ? loaded.subarray(start, end)
      : loaded.then((whole) => whole.subarray(start, end));
  };

  const loadFiles = async () => {
    const content = await get(storePaths.index(release.index), release.index);
    // oxlint-disable-next-line no-unsafe-assignment -- The checksum proves that this is an index of ours.
    const index: StoreIndex = JSON.parse(new TextDecoder().decode(content));
    await Promise.all(
      index.parts
        .filter((part) => part.package === INSTALLATION)
        .map(async (part) => await loadPart(part))
    );
    return openIndex(index, loadContent);
  };

  const [files, pdftex, bibtex] = await Promise.all([
    loadFiles(),
    loadProgram("pdftex"),
    loadProgram("bibtex"),
  ]);
  return { bibtex, pdftex, ...files };
};
