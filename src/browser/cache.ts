/**
 * Caches the store's files in IndexedDB. All projects and all releases share
 * the cache, because a checksum always means the same content.
 *
 * A compile works without the cache. If the browser refuses to store a file or
 * deletes it, the next compile downloads it again.
 *
 * Every function waits until its transaction has ended. In Safari, pdfTeX can
 * keep running after the page has ended its worker, and an open transaction
 * would then block the database for the next worker.
 */
import type { StoreCache } from "../store/open-store";

const DATABASE = "typewright-tex";
/** The content of each file, by checksum. */
const CONTENTS = "contents";
/**
 * The size and the last use of each file. Reading them doesn't load any
 * content.
 */
const USES = "uses";

interface Use {
  lastUsed: number;
  size: number;
}

const LARGEST_CACHE = 1_000_000_000;
/**
 * Sometimes the browser never answers. After this time, the compile continues
 * without the cache.
 */
const OPEN_TIMEOUT = 2000;

/** IndexedDB doesn't know the type of its values, so the caller names it. */
const resultOf = async <T>(request: IDBRequest): Promise<T> => {
  const { promise, reject, resolve } = Promise.withResolvers<T>();
  request.addEventListener("success", () => {
    // oxlint-disable-next-line no-unsafe-argument -- Only this file writes to the database.
    resolve(request.result);
  });
  request.addEventListener("error", () => {
    reject(request.error ?? new Error("IndexedDB failed"));
  });
  return await promise;
};

const endOf = async (transaction: IDBTransaction): Promise<void> => {
  const { promise, reject, resolve } = Promise.withResolvers<true>();
  transaction.addEventListener("complete", () => {
    resolve(true);
  });
  transaction.addEventListener("abort", () => {
    reject(transaction.error ?? new Error("IndexedDB failed"));
  });
  await promise;
};

const openDatabase = async (): Promise<IDBDatabase> => {
  const request = indexedDB.open(DATABASE, 1);
  request.addEventListener("upgradeneeded", () => {
    request.result.createObjectStore(CONTENTS);
    request.result.createObjectStore(USES);
  });
  const database = await resultOf<IDBDatabase>(request);
  // Another tab needs a newer version of the database, or wants to delete it.
  database.addEventListener("versionchange", () => {
    database.close();
  });
  return database;
};

export interface BrowserCache extends StoreCache {
  /**
   * Marks every file that this page has used as used now. If the cache is too
   * large, this also deletes the files that have been unused for longest.
   */
  cleanUp: () => Promise<void>;
}

const createCache = (database: IDBDatabase, largest: number): BrowserCache => {
  // The files that this page has used. The cache never deletes them.
  const used = new Set<string>();
  const change = () => {
    const transaction = database.transaction([CONTENTS, USES], "readwrite");
    return {
      contents: transaction.objectStore(CONTENTS),
      transaction,
      uses: transaction.objectStore(USES),
    };
  };

  return {
    cleanUp: async () => {
      try {
        const { contents, transaction, uses } = change();
        // Both lists have the same order.
        const [checksums, all] = await Promise.all([
          resultOf<IDBValidKey[]>(uses.getAllKeys()),
          resultOf<Use[]>(uses.getAll()),
        ]);
        const lastUsed = Date.now();
        let total = 0;
        const unused: (Use & { checksum: IDBValidKey })[] = [];
        for (const [index, { size, ...use }] of all.entries()) {
          const checksum = checksums[index] ?? "";
          total += size;
          if (typeof checksum === "string" && used.has(checksum)) {
            uses.put({ lastUsed, size }, checksum);
          } else {
            unused.push({ ...use, checksum, size });
          }
        }
        unused.sort((one, other) => one.lastUsed - other.lastUsed);
        for (const { checksum, size } of unused) {
          if (total <= largest) {
            break;
          }
          contents.delete(checksum);
          uses.delete(checksum);
          total -= size;
        }
        await endOf(transaction);
      } catch {
        // The next compile tries again.
      }
    },
    read: async (checksum) => {
      let content: Uint8Array<ArrayBuffer> | undefined;
      try {
        const transaction = database.transaction(CONTENTS);
        const request = transaction.objectStore(CONTENTS).get(checksum);
        [content] = await Promise.all([
          resultOf<Uint8Array<ArrayBuffer> | undefined>(request),
          endOf(transaction),
        ]);
      } catch {
        // The browser closed the database, so the file downloads again.
      }
      if (content !== undefined) {
        used.add(checksum);
      }
      return content;
    },
    write: async (checksum, content) => {
      used.add(checksum);
      try {
        const { contents, transaction, uses } = change();
        contents.put(content, checksum);
        uses.put({ lastUsed: Date.now(), size: content.length }, checksum);
        await endOf(transaction);
      } catch {
        // The browser closed the database, or the disk is full.
      }
    },
  };
};

/** Opens the cache, or returns undefined if this browser has none. */
export const openCache = async (
  largest = LARGEST_CACHE
): Promise<BrowserCache | undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const timer = setTimeout(resolve, OPEN_TIMEOUT);
  try {
    const database = await Promise.race([openDatabase(), promise]);
    return database && createCache(database, largest);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};
