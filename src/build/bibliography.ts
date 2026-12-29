/**
 * Decides when BibTeX has to run. pdfTeX writes the citations of a document
 * into its .aux file, and BibTeX turns them into a reference list, a .bbl file.
 */
import type { FileSystem } from "../engine/file-system";
import { resolvePath } from "../engine/file-system";

const decoder = new TextDecoder();

/** The commands that BibTeX reads. It skips every other line of an .aux file. */
const COMMAND =
  /^\\(?<name>@input|bibdata|bibstyle|citation)\{(?<value>[^}]*)\}/gmu;

/** This file lists every file of TeX Live, one name per line. */
const FILE_LIST = "texmf-dist/ls-R";

/**
 * The part of a file that BibTeX reads. If it stays the same, BibTeX doesn't
 * have to run again.
 */
export const seenByBibtex = (path: string, content: Uint8Array): string => {
  const text = decoder.decode(content);
  return path.endsWith(".aux") ? (text.match(COMMAND) ?? []).join("\n") : text;
};

interface Citations {
  hasCitations: boolean;
  /** The names of the .bib files. */
  databases: string[];
}

/** Reads an .aux file, and those of the chapters that it includes. */
const readCitations = async (
  fileSystem: FileSystem,
  folder: string,
  aux: string
): Promise<Citations> => {
  const content = await fileSystem.read(resolvePath(folder, aux));
  const found: Citations = { databases: [], hasCitations: false };
  for (const { groups } of decoder.decode(content).matchAll(COMMAND)) {
    const { name, value = "" } = groups ?? {};
    if (name === "citation") {
      found.hasCitations = true;
    } else if (name === "bibdata") {
      found.databases.push(...value.split(","));
    } else if (name === "@input") {
      // oxlint-disable-next-line no-await-in-loop -- One file after another.
      const chapter = await readCitations(fileSystem, folder, value);
      found.databases.push(...chapter.databases);
      found.hasCitations ||= chapter.hasCitations;
    }
  }
  return found;
};

export interface BibliographyOptions {
  fileSystem: FileSystem;
  /** The folder where the programs run. */
  folder: string;
  texLive: string;
  /** The reference list, such as `main.bbl`. */
  list: string;
}

/**
 * Whether BibTeX should make this reference list. As with latexmk, it also runs
 * if there are no citations, and the list is then empty.
 *
 * A paper from arXiv often comes with its list but without the .bib file.
 * BibTeX must not run then, because it would replace the list with an empty
 * one. If there are citations but no list, BibTeX runs anyway, so that its log
 * names the missing file.
 */
export const canMakeBibliography = async ({
  fileSystem,
  folder,
  texLive,
  list,
}: BibliographyOptions): Promise<boolean> => {
  const aux = list.replace(/bbl$/u, "aux");
  const { databases, hasCitations } = await readCitations(
    fileSystem,
    folder,
    aux
  );
  if (databases.length === 0) {
    return false;
  }
  // BibTeX doesn't read the list. This loads it, so that the compile can tell
  // later whether the list has changed.
  const hasList =
    (await fileSystem.read(resolvePath(folder, list))) !== undefined;
  if (!hasList && hasCitations) {
    return true;
  }
  const inProject = (name: string) =>
    fileSystem.find(resolvePath(folder, name)) !== undefined;
  const missing = databases
    .map((name) => (name.endsWith(".bib") ? name : `${name}.bib`))
    .filter((name) => !inProject(name));
  if (missing.length === 0) {
    return true;
  }
  const files = await fileSystem.read(resolvePath(texLive, FILE_LIST));
  const names = new Set(decoder.decode(files).split("\n"));
  return missing.every((name) => names.has(name));
};
