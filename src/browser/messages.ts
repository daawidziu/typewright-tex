/** The messages between a page and its worker. */
import type { CompileResult } from "../build/compile";
import type { ReleaseName } from "../store/release";

/** The first message to a worker. */
export interface StartMessage {
  type: "start";
  release: ReleaseName;
  store: string;
}

/** A job for the worker, which gets one at a time. */
export type JobMessage =
  | { type: "prepare" }
  | {
      type: "compile";
      date: Date | undefined;
      main: string;
      /** The files of the project. The page loads them. */
      project: { path: string; size: number }[];
    };

/** The answer to a {@link LoadMessage}. */
export type FileMessage =
  | { type: "file"; path: string; content: Uint8Array<ArrayBuffer> }
  | { type: "file"; path: string; error: string };

/** Asks the page for a file of the project, because a program has opened it. */
export interface LoadMessage {
  type: "load";
  path: string;
}

export type ToWorker = StartMessage | JobMessage | FileMessage;

export type FromWorker =
  | LoadMessage
  | { type: "prepared" }
  | { type: "compiled"; result: CompileResult }
  | { type: "failed"; message: string };

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
