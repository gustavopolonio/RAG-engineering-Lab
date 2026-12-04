import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

export function readProjectName(body: unknown): string {
  const result = resourceNameInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PROJECT", "Send a JSON object with a valid, nonblank name.");
  }
  return result.data.name;
}

export function readProjectId(value: string): string {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PROJECT_ID", "Project ID must be a valid UUID.");
  }
  return result.data;
}
