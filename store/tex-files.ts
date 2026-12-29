/** Finds the files of TeX Live that pdfTeX and BibTeX can use. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface TexFile {
  /** The path in TeX Live, such as `texmf-dist/tex/latex/amsmath/amsmath.sty`. */
  path: string;
  size: number;
  /** The TeX package that has the file. */
  package: string;
}

const FONTS = "texmf-dist/fonts";
/**
 * Where pdfTeX and BibTeX look for files, by the settings in `texmf.cnf`. The
 * other folders are for other programs, such as XeTeX and Metafont.
 */
const SEARCHED = [
  "texmf-dist/bibtex",
  "texmf-dist/tex",
  "texmf-dist/web2c",
  `${FONTS}/enc`,
  `${FONTS}/map`,
  `${FONTS}/pk`,
  `${FONTS}/sfd`,
  `${FONTS}/tfm`,
  `${FONTS}/type1`,
  `${FONTS}/vf`,
];
/**
 * pdfTeX uses a font in these folders only if a font map names it. Most have no
 * map.
 */
const MODERN_FONTS = [`${FONTS}/opentype`, `${FONTS}/truetype`];
const MODERN_FONT = /[^\s<["]+\.(?:otf|ttc|ttf)\b/giu;

const listFiles = (root: string, folder: string): string[] =>
  readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name))
    );

/**
 * Finds out which TeX package has each file. TeX Live's list of packages has a
 * line `name amsmath` for a package, and a line with a space and a path for
 * each of its files.
 */
export const readPackages = (list: string): Map<string, string> => {
  const packages = new Map<string, string>();
  let name = "";
  for (const line of list.split("\n")) {
    if (line.startsWith("name ")) {
      name = line.slice("name ".length);
    } else if (line.startsWith(" ")) {
      const [file = ""] = line.slice(1).split(" ");
      packages.set(file, name);
    }
  }
  return packages;
};

/** The files that the store needs, sorted by their path. */
export const findTexFiles = (root: string): TexFile[] => {
  const packages = readPackages(
    readFileSync(path.join(root, "tlpkg/texlive.tlpdb"), "utf-8")
  );
  const files = SEARCHED.flatMap((folder) => listFiles(root, folder));
  const usedFonts = new Set(
    files
      .filter((file) => file.startsWith(`${FONTS}/map/`))
      .flatMap((file) => {
        const map = readFileSync(path.join(root, file), "latin1");
        return [...map.matchAll(MODERN_FONT)].map(([name]) =>
          name.toLowerCase()
        );
      })
  );
  const fonts = MODERN_FONTS.flatMap((folder) =>
    listFiles(root, folder)
  ).filter((file) => usedFonts.has(path.basename(file).toLowerCase()));

  return [...files, ...fonts].toSorted().map((file) => {
    const name = packages.get(file);
    if (name === undefined) {
      throw new Error(`No package of TeX Live has ${file}`);
    }
    return {
      package: name,
      path: file,
      size: statSync(path.join(root, file)).size,
    };
  });
};
