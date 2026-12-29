/**
 * Opens the store in .work/store through a server on this computer, so that the
 * compiler gets the files as it does in a browser.
 */
import { once } from "node:events";

import type { TexLive } from "../src/build/compile";
import { openStore } from "../src/store/open-store";
import type { Release } from "../src/store/release";
import { newestRelease, releases } from "../src/store/release";
import { createStoreServer } from "./serve";

const { pathname: LOCAL_STORE } = new URL("../.work/store", import.meta.url);

export const openLocalStore = async (
  folder = LOCAL_STORE,
  release: Release = releases[newestRelease]
): Promise<TexLive> => {
  const server = createStoreServer(folder).listen(0, "127.0.0.1");
  await once(server, "listening");
  // The process can end while the server is still running.
  server.unref();
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The server for the store has no port");
  }
  return await openStore(`http://127.0.0.1:${address.port}`, release);
};
