import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

export interface LoadedDocument {
  filename: string;
  content: string;
}

const corpusDirectory = fileURLToPath(new URL("./knowledge-base/", import.meta.url));

export async function loadDocuments(directory = corpusDirectory): Promise<LoadedDocument[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const filenames = entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === ".md")
    .map((entry) => entry.name)
    .sort();

  if (filenames.length === 0) {
    throw new Error(`No Markdown files found in "${directory}".`);
  }

  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const documents: LoadedDocument[] = [];

  for (const filename of filenames) {
    const bytes = await readFile(join(directory, filename));
    try {
      const content = decoder.decode(bytes);
      documents.push({ filename, content });
    } catch (error) {
      throw new Error(`Document "${filename}" is not valid UTF-8.`, { cause: error });
    }
  }

  return documents;
}
