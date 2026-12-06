import type { Request, Response } from "express";
import multer from "multer";
import { ApiError } from "../../http/errors.ts";
import { fileTooLarge, maxFileBytes } from "./validation.ts";

const parseFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileBytes + 1, files: 1, fields: 0, parts: 1 },
}).single("file");

export async function parseDocumentUpload(request: Request, response: Response) {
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

  return request.file;
}
