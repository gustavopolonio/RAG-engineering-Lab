import { extname } from "node:path";
import { z } from "zod";
import { maxEmbeddingInputTokens, supportedEmbeddingModel } from "../../ai/embeddings.ts";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";
import { readKnowledgeBaseId } from "../knowledge-bases/validation.ts";
import { readProjectId } from "../projects/validation.ts";
import { extractPdfText, pdfMediaType } from "./pdf.ts";
import { decodeDocumentText } from "./text.ts";

export const maxFileBytes = 1024 * 1024;
export type DocumentScope = { projectId: string; knowledgeBaseId: string };
export type DocumentUploadFile = { originalname: string; size: number; buffer: Buffer };

export function readDocumentScope(scope: DocumentScope): DocumentScope {
  return {
    projectId: readProjectId(scope.projectId),
    knowledgeBaseId: readKnowledgeBaseId(scope.knowledgeBaseId),
  };
}
const embeddingModel = supportedEmbeddingModel.optional();
const ingestionOptions = z.union([
  z
    .strictObject({
      sizeTokens: z.int().min(1).max(maxEmbeddingInputTokens),
      overlapTokens: z.int().nonnegative(),
      embeddingModel,
    })
    .refine(({ sizeTokens, overlapTokens }) => overlapTokens < sizeTokens)
    .transform(({ sizeTokens, overlapTokens, embeddingModel }) => ({
      chunking: { sizeTokens, overlapTokens },
      embeddingModel,
    })),
  z.strictObject({ embeddingModel }),
]);

export function readDocumentId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_DOCUMENT_ID", "Document ID must be a valid UUID.");
  }
  return result.data;
}

export function readDocumentVersionId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_DOCUMENT_VERSION_ID",
      "Document version ID must be a valid UUID.",
    );
  }
  return result.data;
}

export function readIngestionRunId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success)
    throw new ApiError(400, "INVALID_INGESTION_RUN_ID", "Ingestion run ID must be a valid UUID.");
  return result.data;
}

const chunkOffset = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.int().nonnegative().max(2147483647))
  .default(0);

export function readChunkOffset(value: unknown) {
  const result = chunkOffset.safeParse(value);
  if (!result.success)
    throw new ApiError(
      400,
      "INVALID_CHUNK_OFFSET",
      "Chunk offset must be a nonnegative integer in the PostgreSQL integer range.",
    );
  return result.data;
}

export function readIngestionOptions(body: unknown) {
  const result = ingestionOptions.safeParse(body === undefined ? {} : body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_INGESTION_OPTIONS",
      `Choose a supported embeddingModel. If overriding chunking, provide an integer sizeTokens from 1 to ${maxEmbeddingInputTokens} and an integer overlapTokens from 0 to sizeTokens minus 1.`,
    );
  }
  return result.data;
}
const mediaTypes = new Map([
  [".txt", "text/plain"],
  [".md", "text/markdown"],
  [".pdf", pdfMediaType],
]);

export function fileTooLarge() {
  return new ApiError(413, "DOCUMENT_TOO_LARGE", "Document uploads are limited to 1 MiB.");
}

function validateDocumentContent(bytes: Buffer) {
  let text: string;
  try {
    text = decodeDocumentText(bytes);
  } catch {
    throw new ApiError(422, "INVALID_DOCUMENT_CONTENT", "Document content must be valid UTF-8.");
  }

  if (text.includes("\u0000")) {
    throw new ApiError(
      422,
      "INVALID_DOCUMENT_CONTENT",
      "Document content cannot contain null bytes.",
    );
  }
  if (!text.trim()) {
    throw new ApiError(
      422,
      "INVALID_DOCUMENT_CONTENT",
      "Document content must contain non-whitespace text.",
    );
  }
}

export async function readDocumentUpload(file: DocumentUploadFile | undefined) {
  if (!file || file.size === 0) {
    throw new ApiError(400, "DOCUMENT_FILE_REQUIRED", "Send a nonempty file named 'file'.");
  }
  if (file.size > maxFileBytes) {
    throw fileTooLarge();
  }

  const mediaType = mediaTypes.get(extname(file.originalname).toLowerCase());
  if (!mediaType) {
    throw new ApiError(415, "UNSUPPORTED_DOCUMENT_TYPE", "Upload a .txt, .md, or .pdf file.");
  }

  if (mediaType === pdfMediaType) {
    await extractPdfText(file.buffer);
  } else {
    validateDocumentContent(file.buffer);
  }
  return { filename: file.originalname, mediaType, bytes: file.buffer };
}
