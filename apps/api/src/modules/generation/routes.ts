import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { readRetrievalSearch } from "../retrieval/validation.ts";
import { createGroundedAnswerService } from "./service.ts";

const parseJson = json();

export function createGenerationRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const generate = createGroundedAnswerService(db, client);

  router.post<{ projectId: string }>("/answer", parseJson, async (request, response) => {
    response.set("Cache-Control", "no-store");
    if (!request.is("application/json")) {
      throw new ApiError(415, "INVALID_GENERATION_CONTENT_TYPE", "Send application/json.");
    }
    const search = readRetrievalSearch(request.body);
    const { indexVersionId, prompt, sources, generation } = await generate({
      ...search,
      projectId: request.params.projectId,
    });
    response.json({ indexVersionId, prompt, sources, generation });
  });

  return router;
}
