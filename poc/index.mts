import { loadDocuments } from "./load-documents.mts";

try {
  const documents = await loadDocuments();
  const summary = {
    count: documents.length,
    files: documents.map((document) => document.filename),
  };
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
