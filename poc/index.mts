import { chunkDocument, defaultChunkOptions } from "./chunk-document.mts";
import { loadDocuments } from "./load-documents.mts";

try {
  const [option, ...extraOptions] = process.argv.slice(2);
  if (extraOptions.length > 0 || (option !== undefined && option !== "--embed" && option !== "--store")) {
    throw new Error("Usage: node poc/index.mts [--embed | --store]");
  }
  if (option === "--embed" && !process.env.OPENAI_API_KEY?.trim()) {
    throw new Error("Set OPENAI_API_KEY to use --embed.");
  }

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

  if (option === "--embed") {
    const { embedChunks } = await import("./embed-chunks.mts");
    const batch = await embedChunks(chunks);
    const embeddings = {
      count: batch.chunks.length,
      model: batch.model,
      dimensions: batch.dimensions,
      inputTokens: batch.inputTokens,
    };
    console.log(JSON.stringify({ ...summary, embeddings }, null, 2));
  } else if (option === "--store") {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("Set DATABASE_URL to use --store.");
    }
    const { storeEmbeddings } = await import("./store-embeddings.mts");
    const storage = await storeEmbeddings(chunks, databaseUrl);
    console.log(JSON.stringify({ ...summary, storage }, null, 2));
  } else {
    console.log(JSON.stringify(summary, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
