import { chunkDocument, defaultChunkOptions } from "./chunk-document.mts";
import { loadDocuments } from "./load-documents.mts";

try {
  const documents = await loadDocuments();
  const chunks = documents.flatMap((document) => chunkDocument(document));
  const summary = {
    count: documents.length,
    files: documents.map((document) => document.filename),
    chunking: defaultChunkOptions,
    chunkCount: chunks.length,
    chunks: chunks.map(({ filename, startOffset, endOffset }) => ({
      filename,
      startOffset,
      endOffset,
    })),
  };
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
