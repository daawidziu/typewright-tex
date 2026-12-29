/**
 * Serves the local store to the tests in the browsers. Each test has its own
 * address, `/<name>/…`, and can break the store there:
 *
 *   PUT /<name>/state     "works", "offline", "damaged" or "missing"
 *   GET /<name>/requests  the paths of all downloads so far, one per line
 */
import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";

import type { TestProject } from "vitest/node";

import { createStoreServer } from "../../store/serve";

declare module "vitest" {
  interface ProvidedContext {
    storeServer: string;
  }
}

const { pathname: STORE } = new URL("../../.work/store", import.meta.url);

const setup = async ({ provide }: TestProject): Promise<() => void> => {
  const store = createStoreServer(STORE);
  const states = new Map<string, string>();
  const requests = new Map<string, string[]>();

  const respond = async (
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> => {
    const [, name = "", ...rest] = (request.url ?? "").split("/");
    const path = rest.join("/");
    response.setHeader("access-control-allow-origin", "*");
    response.setHeader("access-control-allow-methods", "GET, PUT");
    if (request.method === "OPTIONS") {
      response.end();
    } else if (path === "state") {
      states.set(name, await text(request));
      response.end();
    } else if (path === "requests") {
      response.setHeader("cache-control", "no-store");
      response.end(requests.get(name)?.join("\n"));
    } else {
      requests.set(name, [...(requests.get(name) ?? []), path]);
      const state = states.get(name);
      if (state === "offline") {
        request.socket.destroy();
      } else if (state === "damaged") {
        // A browser caches this too, as if it were the right content.
        response.setHeader("cache-control", "public, max-age=31536000");
        response.end("damaged");
      } else if (state === "missing") {
        response.writeHead(404).end();
      } else {
        request.url = `/${path}`;
        store.emit("request", request, response);
      }
    }
  };

  const server = createServer((request, response) => {
    void respond(request, response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The server for the tests has no port");
  }
  provide("storeServer", `http://127.0.0.1:${address.port}`);
  return () => {
    server.close();
  };
};

export default setup;
