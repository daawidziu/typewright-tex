import { inject } from "vitest";

/** A store at its own address, which a test can break. */
export const createTestStore = () => {
  const address = `${inject("storeServer")}/${crypto.randomUUID()}`;
  return {
    address,
    requests: async (): Promise<string[]> => {
      const response = await fetch(`${address}/requests`);
      const text = await response.text();
      return text.split("\n").filter((path) => path !== "");
    },
    set: async (state: "damaged" | "missing" | "offline" | "works") => {
      await fetch(`${address}/state`, { body: state, method: "PUT" });
    },
  };
};
