/**
 * Serves the store on this computer, as Cloudflare does online.
 *
 *   bun run serve:store
 */
import { readFile } from "node:fs/promises";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { brotliDecompress } from "node:zlib";

import { CONTENT_TYPES } from "./list-files";

const respond = async (
  folder: string,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const [, kind = ""] = pathname.split("/");
  const file = path.join(folder, pathname);
  const content = await readFile(file);
  response.setHeader("content-type", CONTENT_TYPES[kind] ?? "text/plain");
  // A file never changes, so a browser never has to ask for it again.
  response.setHeader("cache-control", "public, max-age=31536000, immutable");
  response.setHeader("vary", "accept-encoding");
  if (/\bbr\b/u.test(String(request.headers["accept-encoding"]))) {
    response.setHeader("content-encoding", "br");
    response.end(content);
  } else {
    response.end(await promisify(brotliDecompress)(content));
  }
};

export const createStoreServer = (folder: string): Server =>
  createServer((request, response) => {
    // Typewright is at another address, so browsers need this permission.
    response.setHeader("access-control-allow-origin", "*");
    respond(folder, request, response).catch(() => {
      response.writeHead(404).end();
    });
  });

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8787);
  const { pathname: folder } = new URL("../.work/store", import.meta.url);
  createStoreServer(folder).listen(port, "127.0.0.1", () => {
    console.log(`The store is at http://localhost:${port}`);
  });
}
