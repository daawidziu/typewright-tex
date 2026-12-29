import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { buffer, text } from "node:stream/consumers";

import { describe, expect, it, onTestFinished } from "vitest";

import { releases, storePaths } from "../src/store/release";
import { hasStore } from "./compile-document";

interface Stored {
  encoding: string | undefined;
  size: number;
  type: string | undefined;
}

/** A bucket in memory, with the few functions of S3 that the upload uses. */
const openBucket = async () => {
  const files = new Map<string, Stored>();
  const order: string[] = [];
  const add = (key: string, { headers }: IncomingMessage, size: number) => {
    const known = files.get(key);
    files.set(key, {
      encoding: known?.encoding ?? headers["content-encoding"],
      size: (known?.size ?? 0) + size,
      type: known?.type ?? headers["content-type"],
    });
  };
  const respond = async (
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> => {
    const { pathname, searchParams } = new URL(
      request.url ?? "/",
      "http://localhost"
    );
    const key = decodeURIComponent(pathname).replace(/^\/tex\/?/u, "");
    if (request.method === "GET") {
      const start = Number(searchParams.get("continuation-token") ?? 0);
      const all = [...files];
      const page = all.slice(start, start + 1000);
      const more = start + page.length < all.length;
      response.end(
        `<?xml version="1.0"?><ListBucketResult><Name>tex</Name><IsTruncated>${more}</IsTruncated>${
          more
            ? `<NextContinuationToken>${start + page.length}</NextContinuationToken>`
            : ""
        }${page
          .map(
            ([name, { size }]) =>
              `<Contents><Key>${name}</Key><Size>${size}</Size></Contents>`
          )
          .join("")}</ListBucketResult>`
      );
    } else if (request.method === "PUT") {
      const { length } = await buffer(request);
      add(key, request, length);
      if (!searchParams.has("partNumber")) {
        order.push(key);
      }
      response.setHeader("etag", '"1"');
      response.end();
    } else if (searchParams.has("uploads")) {
      add(key, request, 0);
      response.end(
        `<?xml version="1.0"?><InitiateMultipartUploadResult><UploadId>1</UploadId></InitiateMultipartUploadResult>`
      );
    } else {
      await text(request);
      order.push(key);
      response.end(
        `<?xml version="1.0"?><CompleteMultipartUploadResult><ETag>"1"</ETag></CompleteMultipartUploadResult>`
      );
    }
  };
  const server = createServer((request, response) => {
    void respond(request, response);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
  });
  const address = server.address();
  const port = typeof address === "object" ? address?.port : undefined;
  const upload = async (...args: string[]) => {
    const run = spawn("bun", ["store/upload.ts", ...args], {
      env: {
        ...process.env,
        S3_ACCESS_KEY_ID: "test",
        S3_BUCKET: "tex",
        S3_ENDPOINT: `http://127.0.0.1:${port}`,
        S3_SECRET_ACCESS_KEY: "test",
      },
    });
    const [output, errors] = await Promise.all([
      text(run.stdout),
      text(run.stderr),
    ]);
    return { errors, output };
  };
  return { files, order, upload };
};

describe.skipIf(!hasStore)("the upload", () => {
  it("adds what is missing, and the release last", async () => {
    const { files, order, upload } = await openBucket();
    const { output: plan } = await upload();
    expect(plan).toContain("are missing in the bucket");
    expect(files.size).toBe(0);

    expect(await upload("--yes")).toMatchObject({ errors: "" });
    const { engines, index } = releases["2026.1"];
    expect(order.at(-1)).toBe(storePaths.release("2026.1"));
    expect(files.get(storePaths.index(index))).toMatchObject({
      encoding: "br",
    });
    expect(
      files.get(storePaths.engine("pdftex", engines.pdftex))
    ).toMatchObject({ encoding: "br", type: "application/wasm" });

    const uploaded = order.length;
    const { output: again } = await upload("--yes");
    expect(again).toContain(" 0 are missing");
    expect(order).toHaveLength(uploaded);
  });

  it("stops if a file in the bucket is different", async () => {
    const { files, upload } = await openBucket();
    const { pdftex } = releases["2026.1"].engines;
    files.set(storePaths.engine("pdftex", pdftex), {
      encoding: "br",
      size: 1,
      type: "application/wasm",
    });
    const { errors } = await upload("--yes");
    expect(errors).toContain("is different in the bucket");
    expect(files.size).toBe(1);
  });
});
