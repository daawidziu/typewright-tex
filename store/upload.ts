/**
 * Uploads a release to the bucket behind packages.typewright.sh. It adds only
 * what is missing, and never changes or deletes a file.
 *
 *   bun run upload:store        Shows what is missing
 *   bun run upload:store --yes  Uploads it. Everybody can see it after that
 *
 * The address of the bucket and the key come from S3_ENDPOINT, S3_BUCKET,
 * S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.
 */
import path from "node:path";
import { parseArgs } from "node:util";

import { file as openFile, S3Client } from "bun";

import { newestRelease } from "../src/store/release";
import { CONTENT_TYPES, listFiles } from "./list-files";

const AT_THE_SAME_TIME = 32;

const listBucket = async (bucket: S3Client): Promise<Map<string, number>> => {
  const found = new Map<string, number>();
  let continuationToken: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- Each page has the token of the next one.
    const page = await bucket.list({ continuationToken });
    for (const { key, size } of page.contents ?? []) {
      found.set(key, Number(size));
    }
    continuationToken =
      page.isTruncated === true ? page.nextContinuationToken : undefined;
  } while (continuationToken !== undefined);
  return found;
};

const { pathname: store } = new URL("../.work/store", import.meta.url);
const { values } = parseArgs({
  options: { yes: { default: false, type: "boolean" } },
});

const bucket = new S3Client();
const there = await listBucket(bucket);
const files = await listFiles(store, newestRelease);
const missing: { name: string; size: number }[] = [];
for (const name of files) {
  const { size } = openFile(path.join(store, name));
  const known = there.get(name);
  if (known === undefined) {
    missing.push({ name, size });
  } else if (known !== size) {
    throw new Error(`${name} is different in the bucket. Look at it first.`);
  }
}
const total = missing.reduce((sum, { size }) => sum + size, 0);
console.log(
  `${newestRelease} has ${files.length} files. ${missing.length} are missing in the bucket, with ${(total / 1e6).toFixed(0)} MB.`
);

const upload = async (name: string): Promise<void> => {
  const [kind = ""] = name.split("/");
  await bucket.write(name, openFile(path.join(store, name)), {
    contentEncoding: "br",
    retry: 5,
    type: CONTENT_TYPES[kind],
  });
};

if (values.yes) {
  // The release file comes last.
  const release = missing.at(-1);
  const waiting = missing.slice(0, -1).values();
  let done = 0;
  const uploadFiles = async (): Promise<void> => {
    for (const { name } of waiting) {
      // oxlint-disable-next-line no-await-in-loop -- One file after another.
      await upload(name);
      done += 1;
      if (done % 500 === 0) {
        console.log(`${done} of ${missing.length}`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, uploadFiles));
  if (release !== undefined) {
    await upload(release.name);
  }
  console.log("Uploaded everything");
} else if (missing.length > 0) {
  console.log("To upload them: bun run upload:store --yes");
}
