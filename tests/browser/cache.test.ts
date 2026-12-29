import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BrowserCache } from "../../src/browser/cache";
import { openCache } from "../../src/browser/cache";

const deleteCache = async (): Promise<void> => {
  const { promise, reject, resolve } = Promise.withResolvers<true>();
  const request = indexedDB.deleteDatabase("typewright-tex");
  request.addEventListener("success", () => {
    resolve(true);
  });
  request.addEventListener("error", () => {
    reject(request.error ?? new Error("The database is still there"));
  });
  await promise;
};

const bytes = (size: number) => new Uint8Array(size).fill(7);

const open = async (largest?: number): Promise<BrowserCache> => {
  const cache = await openCache(largest);
  if (cache === undefined) {
    throw new Error("This browser has no cache");
  }
  return cache;
};

/** Saves files as one page does, and then closes the page. */
const save = async (time: number, ...names: string[]) => {
  vi.setSystemTime(time);
  const cache = await open();
  await Promise.all(
    names.map(async (name) => {
      await cache.write(name, bytes(100));
    })
  );
  await cache.cleanUp();
};

const list = async (...names: string[]) => {
  const cache = await open();
  const contents = await Promise.all(names.map(cache.read));
  return names.filter((_, index) => contents[index] !== undefined);
};

describe("the cache", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await deleteCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps what one page downloaded for the next one", async () => {
    await save(1, "a");
    const cache = await open();
    expect(await cache.read("a")).toEqual(bytes(100));
    expect(await cache.read("b")).toBeUndefined();
  });

  it("deletes what nobody has used for longest", async () => {
    await save(1, "a");
    await save(2, "b");
    await save(3, "c");
    // This page uses the oldest one again.
    vi.setSystemTime(4);
    const cache = await open(250);
    await cache.read("a");
    await cache.cleanUp();
    expect(await list("a", "b", "c")).toEqual(["a", "c"]);
  });

  it("never deletes what this page uses", async () => {
    await save(1, "a");
    const cache = await open(150);
    await cache.write("b", bytes(100));
    await cache.write("c", bytes(100));
    await cache.cleanUp();
    expect(await list("a", "b", "c")).toEqual(["b", "c"]);
  });

  it("goes on when another page deletes everything", async () => {
    const cache = await open();
    await deleteCache();
    await cache.write("a", bytes(100));
    await cache.cleanUp();
    expect(await cache.read("a")).toBeUndefined();
  });

  it("isn't there if the browser refuses it", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new DOMException("No", "SecurityError");
      },
    });
    expect(await openCache()).toBeUndefined();
  });

  it("isn't there if the browser doesn't answer", async () => {
    vi.stubGlobal("indexedDB", { open: () => new EventTarget() });
    expect(await openCache()).toBeUndefined();
  });
});
