import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { logger } from "../../logger.ts";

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
