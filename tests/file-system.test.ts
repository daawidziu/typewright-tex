import { setImmediate } from "node:timers/promises";

import { describe, expect, it } from "vitest";

import { FileSystem, listFolder, resolvePath } from "../src/engine/file-system";
import { createFolder } from "../src/engine/folder";

const encode = (text: string) => new TextEncoder().encode(text);

const createProject = () => {
  const main = encode("main");
  const fileSystem = new FileSystem();
  fileSystem.mount(
    "/project",
    createFolder([
      { load: () => main, path: "main.tex", size: main.length },
      {
        load: async () => await setImmediate(encode("one")),
        path: "chapters/one.tex",
        size: 3,
      },
    ])
  );
  const read = async (path: string) =>
    new TextDecoder().decode(await fileSystem.read(path));
  const list = (path: string) => {
    const node = fileSystem.find(path);
    return node?.kind === "folder" ? listFolder(node) : undefined;
  };
  return { fileSystem, list, main, read };
};

describe("a file system", () => {
  it("resolves paths", () => {
    expect(resolvePath("/project/paper", "../figures/./a.pdf")).toBe(
      "/project/figures/a.pdf"
    );
    expect(resolvePath("/", "../..")).toBe("/");
  });

  it("reads files from a folder", async () => {
    const { fileSystem, list, read } = createProject();
    expect(list("/project")).toEqual(["chapters", "main.tex"]);
    expect(await read("/project/chapters/one.tex")).toBe("one");
    expect(fileSystem.find("/project/main.tex/one")).toBeUndefined();
    expect(await fileSystem.read("/project/two.tex")).toBeUndefined();
  });

  it("never changes the files that it got", async () => {
    const { fileSystem, main, read } = createProject();
    await fileSystem.read("/project/main.tex");
    const file = fileSystem.find("/project/main.tex");
    if (file?.kind !== "file") {
      throw new Error("There is no main.tex");
    }
    fileSystem.write("/project/main.tex", file, 2, encode("XYZ"));
    expect(await read("/project/main.tex")).toBe("maXYZ");
    expect(main).toEqual(encode("main"));
    expect(file.original).toBe(main);
  });

  it("knows what the programs wrote", async () => {
    const { fileSystem, list, read } = createProject();
    fileSystem.add("/project/input.aux", encode("input"));
    const file = fileSystem.create("/project/chapters/one.aux");
    if (file === undefined) {
      throw new Error("There is no chapters folder");
    }
    // Longer than the first buffer, so it has to grow.
    for (let index = 0; index < 3000; index += 1) {
      const path = "/project/chapters/one.aux";
      fileSystem.write(path, file, file.size, encode("ab"));
    }
    expect([...fileSystem.written]).toEqual(["/project/chapters/one.aux"]);
    expect(await read("/project/chapters/one.aux")).toBe("ab".repeat(3000));

    fileSystem.move("/project/chapters/one.aux", "/project/two.aux");
    fileSystem.remove("/project/main.tex");
    expect([...fileSystem.written]).toEqual(["/project/two.aux"]);
    expect(list("/project")).toEqual(["chapters", "input.aux", "two.aux"]);
    expect(list("/project/chapters")).toEqual(["one.tex"]);
    expect(fileSystem.create("/nowhere/file")).toBeUndefined();
  });
});
