import { mkdir, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { logger } from "../../logger.ts";

export function readOriginalDocument(directory: string, storageKey: string) {
  return readFile(join(directory, storageKey));
}

export function removeOriginalDocument(directory: string, storageKey: string) {
  return rm(join(directory, storageKey), { force: true });
}

export async function writeOriginalDocument(directory: string, storageKey: string, bytes: Buffer) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, storageKey);
  const file = await open(path, "wx", 0o600);
  try {
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(path, { force: true }).catch(() => {
      logger.error({ storageKey }, "Could not remove a partially written original document.");
    });
    throw error;
  }
}
