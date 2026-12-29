/** Compiles in a worker, so that the page never freezes. */
import type { TexLive } from "../build/compile";
import { compile } from "../build/compile";
import { createFolder } from "../engine/folder";
import { openStore } from "../store/open-store";
import { releases } from "../store/release";
import { openCache } from "./cache";
import type {
  FileMessage,
  FromWorker,
  JobMessage,
  StartMessage,
  ToWorker,
} from "./messages";
import { messageOf } from "./messages";

const send = (message: FromWorker, transfer: Transferable[] = []): void => {
  self.postMessage(message, { transfer });
};

let settings: StartMessage | undefined;
const cache = openCache();
/** Settles when the cache is clean. No program may run before that. */
let cleaning: Promise<void> | undefined;
let texLive: Promise<TexLive> | undefined;

const openTexLive = async (): Promise<TexLive> => {
  if (settings === undefined) {
    throw new Error("The worker has no settings yet");
  }
  const { release, store } = settings;
  return await openStore(store, releases[release], { cache: await cache });
};

const getTexLive = async (): Promise<TexLive> => {
  texLive ??= openTexLive();
  try {
    return await texLive;
  } catch (error) {
    // The next job tries again.
    texLive = undefined;
    throw error;
  }
};

/** The files that the page is loading. */
const loading = new Map<string, PromiseWithResolvers<Uint8Array>>();

const loadFromPage = async (path: string): Promise<Uint8Array> => {
  const file = Promise.withResolvers<Uint8Array>();
  loading.set(path, file);
  send({ path, type: "load" });
  return await file.promise;
};

const receiveFile = (message: FileMessage): void => {
  const file = loading.get(message.path);
  loading.delete(message.path);
  if ("content" in message) {
    file?.resolve(message.content);
  } else {
    file?.reject(new Error(message.error));
  }
};

const runJob = async (job: JobMessage): Promise<void> => {
  try {
    await cleaning;
    const opened = await getTexLive();
    if (job.type === "prepare") {
      send({ type: "prepared" });
      return;
    }
    const { date, main, project } = job;
    const result = await compile({
      date,
      main,
      project: createFolder(
        project.map(({ path, size }) => ({
          load: async () => await loadFromPage(path),
          path,
          size,
        }))
      ),
      texLive: opened,
    });
    send(
      { result, type: "compiled" },
      [...result.files.values()].map(({ buffer }) => buffer)
    );
  } catch (error) {
    send({ message: messageOf(error), type: "failed" });
  }
  // The page already has its result, so it doesn't wait for this.
  const opened = await cache;
  cleaning = opened?.cleanUp();
  await cleaning;
};

self.addEventListener("message", ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === "start") {
    settings = data;
  } else if (data.type === "file") {
    receiveFile(data);
  } else {
    void runJob(data);
  }
});
