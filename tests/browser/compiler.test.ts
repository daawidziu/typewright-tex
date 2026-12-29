import { beforeEach, describe, expect, it, onTestFinished } from "vitest";

import { openCache } from "../../src/browser/cache";
import type { ProjectFile } from "../../src/browser/index";
import { createCompiler, isSupported } from "../../src/browser/index";
import { document, ENDLESS_LOOPS, PAPER } from "../documents";
import { createTestStore } from "./store";

const encoder = new TextEncoder();

const toFiles = (project: Record<string, string>): ProjectFile[] =>
  Object.entries(project).map(([path, text]) => {
    const content = encoder.encode(text);
    return { load: () => content, path, size: content.length };
  });

const HELLO = toFiles({ "main.tex": document("Hello") });
const ENDLESS = toFiles({
  "main.tex": document(String.raw`\def\again{\again}\again`),
});
/** The same files, with a function that runs when pdfTeX opens one. */
const watch = (files: ProjectFile[], onLoad: () => void): ProjectFile[] =>
  files.map((file) => ({
    ...file,
    load: async () => {
      onLoad();
      return await file.load();
    },
  }));

/** The date of the TeX packages, so that every PDF is the same. */
const DATE = new Date("2026-03-01T00:00:00Z");

const open = (store: string) => {
  const compiler = createCompiler({ release: "2026.1", store });
  onTestFinished(compiler.close);
  return {
    ...compiler,
    compile: async (
      project: ProjectFile[],
      options: Partial<Parameters<typeof compiler.compile>[0]> = {}
    ) =>
      await compiler.compile({
        date: DATE,
        main: "main.tex",
        project,
        ...options,
      }),
  };
};

let store: ReturnType<typeof createTestStore>;

const createImage = async (): Promise<Uint8Array> => {
  const canvas = new OffscreenCanvas(8, 8);
  canvas.getContext("2d")?.fillRect(0, 0, 4, 4);
  const image = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await image.arrayBuffer());
};

describe("the compiler in a browser", () => {
  beforeEach(async () => {
    // With this limit, the cache is always too large, so this empties it.
    const cache = await openCache(0);
    await cache?.cleanUp();
    store = createTestStore();
  });

  it("compiles a paper", async () => {
    expect(isSupported()).toBe(true);
    const { files, packages, runs } = await open(store.address).compile(
      toFiles(PAPER)
    );
    expect(runs.map(({ program }) => program)).toEqual([
      "pdflatex",
      "bibtex",
      "pdflatex",
      "pdflatex",
    ]);
    expect([...files.keys()].toSorted()).toEqual([
      "main.aux",
      "main.bbl",
      "main.blg",
      "main.log",
      "main.pdf",
      "main.synctex.gz",
      "main.toc",
    ]);
    expect(packages).toContain("latex");
  });

  it("compiles again without a connection, on a new page", async () => {
    const files = toFiles(PAPER);
    const first = await open(store.address).compile(files);

    // This store has another address, so nothing can come from the HTTP cache.
    const offline = createTestStore();
    await offline.set("offline");
    const second = await open(offline.address).compile(files);
    expect(second.files).toEqual(first.files);
    expect(await offline.requests()).toEqual([]);
  });

  it("downloads each file once, and only what the document uses", async () => {
    const compiler = open(store.address);
    await compiler.prepare();
    const prepared = await store.requests();
    expect(prepared.filter((path) => path.startsWith("engines/"))).toHaveLength(
      2
    );
    await compiler.compile(HELLO);
    const all = await store.requests();
    expect(all.length).toBeGreaterThan(prepared.length);
    await compiler.compile(HELLO);
    expect(await store.requests()).toEqual(all);
    expect(new Set(all).size).toBe(all.length);
    expect(all.filter((path) => path.includes("/pgf/"))).toEqual([]);
  });

  it.each(["offline", "missing", "damaged"] as const)(
    "fails if the store is %s, and works again after that",
    async (state) => {
      const compiler = open(store.address);
      await store.set(state);
      await expect(compiler.compile(HELLO)).rejects.toThrow(store.address);
      await store.set("works");
      await compiler.prepare();

      await store.set(state);
      await expect(compiler.compile(HELLO)).rejects.toThrow("/packages/");
      await store.set("works");
      const { files } = await compiler.compile(HELLO);
      expect(files.has("main.pdf")).toBe(true);
    }
  );

  it("loads a figure when the document uses it", async () => {
    const image = await createImage();
    const loaded: string[] = [];
    const figures = ["used.png", "unused.png"].map((path) => ({
      load: async () => {
        loaded.push(path);
        return await Promise.resolve(image);
      },
      path,
      size: image.length,
    }));
    const main = toFiles({
      "main.tex": document(
        String.raw`\includegraphics{used}`,
        String.raw`\usepackage{graphicx}`
      ),
    });
    const compiler = open(store.address);
    const { runs } = await compiler.compile([...main, ...figures]);
    expect(runs.map(({ exitCode }) => exitCode)).toEqual([0]);
    expect(loaded).toEqual(["used.png"]);
    // The page can still use the figure.
    expect(image.length).toBeGreaterThan(0);

    const broken = figures.map((figure) => ({
      ...figure,
      load: () => {
        throw new Error("no connection");
      },
    }));
    await expect(compiler.compile([...main, ...broken])).rejects.toThrow(
      "Couldn't load used.png: no connection"
    );
    const again = await compiler.compile([...main, ...figures]);
    expect(again.files.has("main.pdf")).toBe(true);
  });

  it("returns the log of a document with a mistake", async () => {
    const { files, runs } = await open(store.address).compile(
      toFiles({ "main.tex": document(String.raw`Hello \unknown`) })
    );
    expect(runs.map(({ exitCode }) => exitCode)).toEqual([1]);
    expect(new TextDecoder().decode(files.get("main.log"))).toContain(
      "Undefined control sequence"
    );
    await expect(open(store.address).compile([])).rejects.toThrow(
      "main.tex doesn't exist"
    );
  });

  it("ends endless loops before the call stack is full", async () => {
    const compiler = open(store.address);
    for (const [body = "", limit] of ENDLESS_LOOPS) {
      // oxlint-disable-next-line no-await-in-loop -- One compile runs at a time.
      const { files } = await compiler.compile(
        toFiles({ "main.tex": document(body) })
      );
      expect(new TextDecoder().decode(files.get("main.log"))).toContain(limit);
    }
  });

  it("stops a compile, and the next one works", async () => {
    const compiler = open(store.address);
    const controller = new AbortController();
    const endless = watch(ENDLESS, () => {
      // By then, pdfTeX is in the endless loop.
      setTimeout(() => {
        controller.abort(new Error("Stopped"));
      }, 500);
    });
    const stopped = compiler.compile(endless, { signal: controller.signal });
    const next = compiler.compile(HELLO);
    await expect(stopped).rejects.toThrow("Stopped");
    const { files } = await next;
    expect(files.has("main.pdf")).toBe(true);
  });

  it("runs one compile after another", async () => {
    const compiler = open(store.address);
    const order: string[] = [];
    const compile = async (name: string, signal?: AbortSignal) => {
      const files = watch(HELLO, () => {
        order.push(name);
      });
      await compiler.compile(files, { signal });
      order.push(`${name} ended`);
    };
    const controller = new AbortController();
    const first = compile("first");
    const second = compile("second", controller.signal);
    const third = compile("third");
    controller.abort(new Error("Stopped"));
    // The second compile doesn't wait for the first one before it rejects.
    await expect(second).rejects.toThrow("Stopped");
    expect(order).not.toContain("first ended");
    await Promise.all([first, third]);
    expect(order).toEqual(["first", "first ended", "third", "third ended"]);

    await expect(compile("late", AbortSignal.abort())).rejects.toThrow();
  });

  it("stops everything when it closes", async () => {
    const compiler = open(store.address);
    const compiles = [compiler.compile(HELLO), compiler.compile(HELLO)];
    compiler.close();
    const results = await Promise.allSettled([
      ...compiles,
      compiler.compile(HELLO),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({
        reason: { message: "The compiler is closed" },
      });
    }
  });
});
