/**
 * Packs @typewright/tex as .work/typewright-tex.tgz. The package has our code as
 * JavaScript.
 *
 *   bun run build:package
 */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";

import { $ } from "bun";

import packageJson from "../package.json" with { type: "json" };

const { pathname: root } = new URL("..", import.meta.url);
const output = `${root}.work/package`;

/** What a project can import, and the file in src for each. */
const ENTRIES = {
  ".": "index",
  "./browser": "browser/index",
  "./node": "node/index",
};

const build = async (target: "browser" | "node", files: string[]) => {
  const { outputs } = await Bun.build({
    entrypoints: files.map((file) => `${root}src/${file}.ts`),
    root: `${root}src`,
    target,
  });
  for (const file of outputs) {
    // The build renames worker.ts to worker.js, and Vite looks for exactly this
    // text.
    // oxlint-disable-next-line no-await-in-loop -- The files are small.
    const text = await file.text();
    // oxlint-disable-next-line no-await-in-loop -- The files are small.
    await Bun.write(
      `${output}/${file.path}`,
      text.replace('new URL("worker.ts"', 'new URL("worker.js"')
    );
  }
};

await rm(output, { force: true, recursive: true });
await mkdir(output, { recursive: true });
await build("browser", ["index", "browser/index", "browser/worker"]);
await build("node", ["node/index"]);
await $`bunx --no-install tsc --project ${root}tsconfig.package.json`;

const { license, name, type, version } = packageJson;
await writeFile(
  `${output}/package.json`,
  `${JSON.stringify(
    {
      exports: Object.fromEntries(
        Object.entries(ENTRIES).map(([entry, file]) => [
          entry,
          // The types must come first, or TypeScript doesn't find them.
          Object.fromEntries([
            ["types", `./types/${file}.d.ts`],
            ["default", `./${file}.js`],
          ]),
        ])
      ),
      license,
      name,
      type,
      version,
    },
    undefined,
    2
  )}\n`
);
await cp(`${root}LICENSE`, `${output}/LICENSE`);
await cp(`${root}README.md`, `${output}/README.md`);
await $`tar --create --gzip --file ${root}.work/typewright-tex.tgz --directory ${root}.work package`;
console.log(`Built ${name} ${version}: ${root}.work/typewright-tex.tgz`);
