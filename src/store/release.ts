/**
 * The names in the store. Every file except the release file is named after its
 * checksum, the SHA-256 of its content before compression. So these files never
 * change.
 */
import release2026x1 from "./releases/2026.1.json" with { type: "json" };

/** One version of everything: the programs, and the index with all TeX files. */
export interface Release {
  engines: { bibtex: string; pdftex: string };
  index: string;
}

/**
 * The releases that `@typewright/tex` can use. It has its own copy, so that
 * nobody can change a release by changing the store.
 */
export const releases = {
  "2026.1": release2026x1,
} satisfies Record<string, Release>;

export type ReleaseName = keyof typeof releases;

export const newestRelease: ReleaseName = "2026.1";

/** The path of each kind of file in the store. */
export const storePaths = {
  engine: (name: keyof Release["engines"], checksum: string) =>
    `engines/${name}/${checksum}`,
  index: (checksum: string) => `indexes/${checksum}`,
  package: (name: string, checksum: string) => `packages/${name}/${checksum}`,
  release: (name: string) => `releases/${name}.json`,
};
