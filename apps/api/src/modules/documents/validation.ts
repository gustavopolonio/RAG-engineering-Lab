import { extname } from "node:path";
import type { Request, Response } from "express";
import multer from "multer";
import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";
import { decodeDocumentText } from "./text.ts";

const maxFileBytes = 1024 * 1024;
const ingestionOptions = z.union([
  z
    .strictObject({ sizeTokens: z.int().positive(), overlapTokens: z.int().nonnegative() })
    .refine(({ sizeTokens, overlapTokens }) => overlapTokens < sizeTokens),
  z.strictObject({}).transform(() => undefined),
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

export function readIngestionOptions(body: unknown) {
  const result = ingestionOptions.safeParse(body === undefined ? {} : body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_INGESTION_OPTIONS",
      "Provide a positive integer sizeTokens and a nonnegative integer overlapTokens smaller than sizeTokens, or use the defaults.",
    );
  }
  return result.data;
}
const mediaTypes = new Map([
  [".txt", "text/plain"],
  [".md", "text/markdown"],
]);

const parseFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileBytes + 1, files: 1, fields: 0, parts: 1 },
}).single("file");

function fileTooLarge() {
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

export async function readDocumentUpload(request: Request, response: Response) {
  if (!request.is("multipart/form-data")) {
    throw new ApiError(415, "INVALID_UPLOAD_CONTENT_TYPE", "Send multipart/form-data.");
  }

  await new Promise<void>((resolve, reject) => {
    parseFile(request, response, (error?: unknown) => {
      if (!error) {
        resolve();
      } else if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        reject(fileTooLarge());
      } else {
        reject(new ApiError(400, "INVALID_DOCUMENT_UPLOAD", "Send exactly one file named 'file'."));
      }
    });
  });

  const file = request.file;
  if (!file || file.size === 0) {
    throw new ApiError(400, "DOCUMENT_FILE_REQUIRED", "Send a nonempty file named 'file'.");
  }
  if (file.size > maxFileBytes) {
    throw fileTooLarge();
  }

  const mediaType = mediaTypes.get(extname(file.originalname).toLowerCase());
  if (!mediaType) {
    throw new ApiError(415, "UNSUPPORTED_DOCUMENT_TYPE", "Upload a .txt or .md file.");
  }

  validateDocumentContent(file.buffer);
  return { file, mediaType };
}
