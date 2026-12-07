import { fileURLToPath } from "node:url";
import { ApiError } from "../../http/errors.ts";

export const pdfMediaType = "application/pdf";
const maxPages = 100;
const maxTextBytes = 1024 * 1024;

export async function extractPdfText(bytes: Buffer) {
  const invalidPdf = () => new ApiError(422, "INVALID_PDF", "Upload a readable PDF file.");
  if (bytes.toString("latin1", 0, 5) !== "%PDF-") throw invalidPdf();

  const { getDocument, PasswordException, VerbosityLevel } =
    await import("pdfjs-dist/legacy/build/pdf.mjs");
  const packageUrl = import.meta.resolve("pdfjs-dist/package.json");
  const task = getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useWorkerFetch: false,
    stopAtErrors: true,
    verbosity: VerbosityLevel.ERRORS,
    cMapUrl: fileURLToPath(new URL("cmaps/", packageUrl)),
    standardFontDataUrl: fileURLToPath(new URL("standard_fonts/", packageUrl)),
  });

  try {
    const pdf = await task.promise;
    const limitError = () =>
      new ApiError(422, "PDF_EXTRACTION_LIMIT", "PDFs are limited to 100 pages and 1 MiB of text.");
    if (pdf.numPages > maxPages) throw limitError();

    const pages: string[] = [];
    let textBytes = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const text = items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("")
        .replaceAll("\u0000", "")
        .trim();
      page.cleanup();
      if (!text) continue;
      textBytes += Buffer.byteLength(text) + (pages.length ? 2 : 0);
      if (textBytes > maxTextBytes) throw limitError();
      pages.push(text);
    }

    if (!pages.length) {
      throw new ApiError(422, "PDF_TEXT_REQUIRED", "Upload a PDF with selectable text.");
    }
    return pages.join("\n\n");
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof PasswordException) {
      throw new ApiError(422, "PDF_PASSWORD_REQUIRED", "Upload an unlocked PDF file.");
    }
    throw invalidPdf();
  } finally {
    await task.destroy();
  }
}
