import { once } from "node:events";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { File, Folder } from "../src/engine/folder";
import { listReleaseFiles, openUnpackedStore } from "../src/node/index";
import { openStore } from "../src/store/open-store";
import type { Release } from "../src/store/release";
import { buildStore } from "../store/build";
import { createStoreServer } from "../store/serve";

/** The smallest WebAssembly program: only the header. */
const PROGRAM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const LARGE_FONT = "x".repeat(600_000);

/** A tiny TeX Live. */
const TEX_LIVE = {
  "texmf-dist/bibtex/bst/base/plain.bst": "ENTRY",
  "texmf-dist/fonts/enc/dvips/base/8r.enc": "encoding",
  "texmf-dist/fonts/map/dvips/fonts.map": "one One <<Used.otf",
  "texmf-dist/fonts/opentype/fonts/Unused.otf": "unused",
  "texmf-dist/fonts/opentype/fonts/Used.otf": "used",
  "texmf-dist/fonts/pk/font.pk": "bitmap",
  "texmf-dist/fonts/sfd/font.sfd": "subfont",
  "texmf-dist/fonts/source/font.mf": "for Metafont",
  "texmf-dist/fonts/tfm/font.tfm": "metric",
  "texmf-dist/fonts/truetype/fonts/Unused.ttf": "unused",
  "texmf-dist/fonts/type1/fonts/a.pfb": LARGE_FONT,
  "texmf-dist/fonts/type1/fonts/b.pfb": "small",
  "texmf-dist/fonts/vf/font.vf": "virtual",
  // Sorted by its whole path, this file comes between the two in the folder
  // above.
  "texmf-dist/tex/latex/math/more/more.sty": "more",
  "texmf-dist/tex/latex/math/math.sty":
    "\\RequirePackage{symbols, unknown}% \\RequirePackage{math}",
  "texmf-dist/tex/latex/math/symbols.sty": "symbols",
  "texmf-dist/web2c/texmf.cnf": "settings",
  "texmf-var/fonts/map/pdftex/updmap/pdftex.map": "all fonts",
  "texmf.cnf": "our settings",
  "tlpkg/texlive.tlpdb": `name fonts
category Package
runfiles size=1
 texmf-dist/fonts/enc/dvips/base/8r.enc
 texmf-dist/fonts/map/dvips/fonts.map
 texmf-dist/fonts/opentype/fonts/Unused.otf
 texmf-dist/fonts/opentype/fonts/Used.otf
 texmf-dist/fonts/pk/font.pk
 texmf-dist/fonts/sfd/font.sfd
 texmf-dist/fonts/source/font.mf
 texmf-dist/fonts/tfm/font.tfm
 texmf-dist/fonts/truetype/fonts/Unused.ttf
 texmf-dist/fonts/type1/fonts/a.pfb
 texmf-dist/fonts/type1/fonts/b.pfb
 texmf-dist/fonts/vf/font.vf

name math
category Package
runfiles size=1
 texmf-dist/tex/latex/math/math.sty details="Main file"
 texmf-dist/tex/latex/math/more/more.sty
 texmf-dist/tex/latex/math/symbols.sty

name programs
category Package
runfiles size=1
 texmf-dist/bibtex/bst/base/plain.bst
 texmf-dist/web2c/texmf.cnf
`,
};

const find = (folder: Folder, name: string): File | Folder | undefined => {
  let found: File | Folder | undefined = folder;
  for (const part of name.split("/")) {
    found = found?.kind === "folder" ? found.get(part) : undefined;
  }
  return found;
};

const read = async (folder: Folder, name: string): Promise<string> => {
  const file = find(folder, name);
  if (file?.kind !== "file") {
    throw new Error(`${name} isn't a file`);
  }
  const content = new TextDecoder().decode(await file.load());
  expect(content).toHaveLength(file.size);
  return content;
};

describe("the store", () => {
  let folder: string;
  let server: Server;
  let address: string;
  let release: Release;
  let requests: string[];

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "store-"));
    const files = {
      ...Object.fromEntries(
        Object.entries(TEX_LIVE).map(([name, content]) => [
          `texlive/${name}`,
          content,
        ])
      ),
      "engine/bibtex.wasm": PROGRAM,
      "engine/pdflatex.fmt": gzipSync("LaTeX"),
      "engine/pdftex.wasm": PROGRAM,
    };
    await Promise.all(
      Object.entries(files).map(async ([name, content]) => {
        await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
        await writeFile(path.join(folder, name), content);
      })
    );
    release = await buildStore({
      engine: path.join(folder, "engine"),
      name: "2026.1",
      store: path.join(folder, "store"),
      texLive: path.join(folder, "texlive"),
    });

    requests = [];
    server = createStoreServer(path.join(folder, "store"));
    server.on("request", ({ url = "" }) => {
      requests.push(url);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const place = server.address();
    address =
      typeof place === "object" ? `http://127.0.0.1:${place?.port}` : "";
  });

  afterEach(async () => {
    server.close();
    await rm(folder, { recursive: true });
  });

  it("has the files that pdfTeX and BibTeX can use", async () => {
    const { files } = await openStore(address, release);
    expect(await read(files, "texmf.cnf")).toBe("our settings");
    expect(await read(files, "texmf-dist/tex/latex/math/symbols.sty")).toBe(
      "symbols"
    );
    expect(await read(files, "texmf-dist/tex/latex/math/more/more.sty")).toBe(
      "more"
    );
    expect(await read(files, "texmf-dist/fonts/type1/fonts/a.pfb")).toBe(
      LARGE_FONT
    );
    expect(await read(files, "texmf-dist/fonts/type1/fonts/b.pfb")).toBe(
      "small"
    );
    expect(await read(files, "texmf-dist/fonts/opentype/fonts/Used.otf")).toBe(
      "used"
    );
    // TeX saves the format as a gzip file, and the store unpacks it.
    expect(await read(files, "texmf-var/web2c/pdftex/pdflatex.fmt")).toBe(
      "LaTeX"
    );
    for (const name of [
      "tlpkg",
      "texmf-dist/fonts/opentype/fonts/Unused.otf",
      "texmf-dist/fonts/source",
      "texmf-dist/fonts/truetype",
      "texmf-dist/tex/latex/math/unknown.sty",
    ]) {
      expect(find(files, name)).toBeUndefined();
    }
  });

  it("lists the files for TeX as mktexlsr does", async () => {
    const { files } = await openStore(address, release);
    expect(await read(files, "texmf-var/ls-R")).toBe(`.:

./fonts:

./fonts/map:

./fonts/map/pdftex:

./fonts/map/pdftex/updmap:
pdftex.map

./web2c:

./web2c/pdftex:
pdflatex.fmt
`);
  });

  it("downloads a package once, when TeX opens one of its files", async () => {
    const { files } = await openStore(address, release);
    expect(requests.toSorted().map((url) => url.split("/")[1])).toEqual([
      "engines",
      "engines",
      "indexes",
      // The settings, the list of all fonts, and the format.
      "packages",
    ]);
    requests.length = 0;

    const math = find(files, "texmf-dist/tex/latex/math");
    expect(math?.kind === "folder" && [...math.names()].toSorted()).toEqual([
      "math.sty",
      "more",
      "symbols.sty",
    ]);
    expect(requests).toEqual([]);
    await Promise.all([
      read(files, "texmf-dist/tex/latex/math/math.sty"),
      read(files, "texmf-dist/tex/latex/math/symbols.sty"),
    ]);
    expect(requests).toEqual([expect.stringMatching(/^\/packages\/math\//u)]);
  });

  it("opens the same files from the disk", async () => {
    const unpacked = path.join(folder, "unpacked");
    for (const { load, path: name, size } of await listReleaseFiles(
      address,
      release
    )) {
      const file = path.join(unpacked, name);
      // oxlint-disable-next-line no-await-in-loop -- The files are small.
      const content = await load();
      expect(content).toHaveLength(size);
      // oxlint-disable-next-line no-await-in-loop -- The files are small.
      await mkdir(path.dirname(file), { recursive: true });
      // oxlint-disable-next-line no-await-in-loop -- The files are small.
      await writeFile(file, content);
    }
    const { files } = openUnpackedStore(unpacked, release);
    expect(await read(files, "texmf-dist/fonts/type1/fonts/a.pfb")).toBe(
      LARGE_FONT
    );
    expect(await read(files, "texmf-dist/tex/latex/math/symbols.sty")).toBe(
      "symbols"
    );
    expect(await read(files, "texmf-var/web2c/pdftex/pdflatex.fmt")).toBe(
      "LaTeX"
    );
  });

  it("splits a large package", async () => {
    const parts = await readdir(path.join(folder, "store/packages/fonts"));
    // The large font has its own part. So do the files before it and those
    // after it.
    expect(parts).toHaveLength(3);
  });

  it("knows the package of a file", async () => {
    const { packageOf } = await openStore(address, release);
    expect(packageOf("texmf-dist/tex/latex/math/math.sty")).toBe("math");
    expect(packageOf("texmf.cnf")).toBe("installation");
    expect(packageOf("texmf-dist/ls-R")).toBeUndefined();
  });

  it("refuses a wrong file, and tries again the next time", async () => {
    const { files } = await openStore(address, release);
    const packages = path.join(folder, "store/packages");
    const [math = ""] = await readdir(path.join(packages, "math"));
    const [other = ""] = await readdir(path.join(packages, "programs"));
    const place = path.join(packages, "math", math);
    const name = "texmf-dist/tex/latex/math/math.sty";

    await copyFile(place, path.join(folder, "right"));
    await copyFile(path.join(packages, "programs", other), place);
    await expect(read(files, name)).rejects.toThrow("is wrong");
    await rm(place);
    await expect(read(files, name)).rejects.toThrow("status 404");
    await copyFile(path.join(folder, "right"), place);
    expect(await read(files, name)).toContain("RequirePackage");
  });
});
