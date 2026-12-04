import { TextDecoder } from "node:util";

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export function decodeDocumentText(bytes: Uint8Array) {
  return utf8Decoder.decode(bytes);
}

export function normalizeDocumentText(text: string) {
  return text.replace(/\r\n?/g, "\n");
}
