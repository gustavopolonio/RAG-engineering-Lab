import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

export function readKnowledgeBaseId(value: string): string {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_KNOWLEDGE_BASE_ID", "Knowledge base ID must be a valid UUID.");
  }
  return result.data;
}

export function readKnowledgeBaseName(body: unknown): string {
  const result = resourceNameInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_KNOWLEDGE_BASE",
      "Send a JSON object with a valid, nonblank name.",
    );
  }
  return result.data.name;
}
