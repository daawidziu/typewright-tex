/**
 * The SHA-256 of some content, in the form that the store uses for its names.
 */
export const checksumOf = async (
  content: Uint8Array<ArrayBuffer>
): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", content);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const load = async (
  address: string,
  cache?: RequestCache
): Promise<Uint8Array<ArrayBuffer>> => {
  const failed = `Couldn't download ${address}`;
  let content: Uint8Array<ArrayBuffer>;
  let status: number;
  try {
    const response = await fetch(address, { cache });
    ({ status } = response);
    content = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    throw new Error(failed, { cause: error });
  }
  if (status !== 200) {
    throw new Error(`${failed}: status ${status}`);
  }
  return content;
};

/** Downloads a file, and checks its checksum. */
export const download = async (
  address: string,
  checksum: string
): Promise<Uint8Array<ArrayBuffer>> => {
  let content = await load(address);
  if ((await checksumOf(content)) !== checksum) {
    // The browser caches files from the store for a year, even damaged ones.
    // This skips its cache and downloads the file again.
    content = await load(address, "reload");
    if ((await checksumOf(content)) !== checksum) {
      throw new Error(`The content of ${address} is wrong`);
    }
  }
  return content;
};
