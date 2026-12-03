import { chunkDocument, defaultChunkOptions } from "./chunk-document.mts";
import { loadDocuments } from "./load-documents.mts";

try {
  const [option, question, ...extraOptions] = process.argv.slice(2);
  const needsQuestion = option === "--search" || option === "--prompt" || option === "--ask";
  if (
    extraOptions.length > 0 ||
    (option !== undefined && option !== "--embed" && option !== "--store" && !needsQuestion) ||
    (needsQuestion ? !question?.trim() : question !== undefined)
  ) {
    throw new Error('Usage: node poc/index.mts [--embed | --store | --search "question" | --prompt "question" | --ask "question"]');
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

  let result: object = summary;
  if (option === "--embed") {
    const { embedChunks } = await import("./embed-chunks.mts");
    const batch = await embedChunks(chunks);
    const embeddings = {
      count: batch.chunks.length,
      model: batch.model,
      dimensions: batch.dimensions,
      inputTokens: batch.inputTokens,
    };
    result = { ...summary, embeddings };
  } else if (option === "--store" || needsQuestion) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error(`Set DATABASE_URL to use ${option}.`);
    }

    if (option === "--store") {
      const { storeEmbeddings } = await import("./store-embeddings.mts");
      result = { ...summary, storage: await storeEmbeddings(chunks, databaseUrl) };
    } else {
      const { searchChunks } = await import("./search-chunks.mts");
      const search = await searchChunks(question, chunks, databaseUrl);
      if (option === "--prompt") {
        const { buildPrompt } = await import("./build-prompt.mts");
        result = { indexId: search.indexId, prompt: buildPrompt(question, search.matches).prompt };
      } else if (option === "--ask") {
        const { generateAnswer } = await import("./generate-answer.mts");
        const answer = await generateAnswer(question, search.matches);
        result = { indexId: search.indexId, ...answer };
      } else {
        result = { ...summary, search };
      }
    }
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
