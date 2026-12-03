import type OpenAI from "openai";
import { buildPrompt } from "./build-prompt.mts";
import type { DocumentChunk } from "./chunk-document.mts";
import { createOpenAIClient, requestOpenAI } from "./openai-client.mts";

type Citation = Pick<DocumentChunk, "filename" | "startOffset" | "endOffset"> & { id: string };

interface GeneratedAnswer {
  status: "answered" | "insufficient_evidence";
  answer: string;
  citations: Citation[];
  model?: string;
}

const generationModel = "gpt-6-luna";
const insufficientEvidenceAnswer = "The retrieved sources do not provide enough evidence to answer this question.";

export async function generateAnswer(
  question: string,
  chunks: readonly DocumentChunk[],
  client?: OpenAI,
): Promise<GeneratedAnswer> {
  if (chunks.length === 0) {
    return { status: "insufficient_evidence", answer: insufficientEvidenceAnswer, citations: [] };
  }

  const { prompt, sources } = buildPrompt(question, chunks);
  const openai = client ?? createOpenAIClient();
  const response = await requestOpenAI(
    "generation",
    openai.responses.create({
      model: generationModel,
      ...prompt,
      reasoning: { effort: "none" },
      store: false,
      max_output_tokens: 400,
      text: {
        format: {
          type: "json_schema",
          name: "grounded_answer",
          strict: true,
          schema: {
            type: "object",
            properties: {
              status: {
                type: "string",
                enum: ["answered", "insufficient_evidence"],
                description:
                  "Use answered only when the sources support an answer to the question. Otherwise use insufficient_evidence.",
              },
              answer: { type: "string", description: "Answer with inline citations using the provided source IDs." },
            },
            required: ["status", "answer"],
            additionalProperties: false,
          },
        },
      },
    }),
  );

  if (response.status !== "completed" || !response.output_text) {
    throw new Error("OpenAI did not return a completed text answer.");
  }

  let output: unknown;
  try {
    output = JSON.parse(response.output_text);
  } catch (error) {
    throw new Error("OpenAI returned an invalid answer format.", { cause: error });
  }
  if (
    typeof output !== "object" ||
    output === null ||
    !("status" in output) ||
    (output.status !== "answered" && output.status !== "insufficient_evidence") ||
    !("answer" in output) ||
    typeof output.answer !== "string" ||
    output.answer.trim().length === 0
  ) {
    throw new Error("OpenAI returned an invalid answer format.");
  }

  const answer = output.answer.trim();
  const sourcesById = new Map(sources.map(({ id, filename, startOffset, endOffset }) => [
    id,
    { id, filename, startOffset, endOffset },
  ]));
  const citedIds = new Set(Array.from(answer.matchAll(/\[(S\d+)\]/g), ([, id]) => id));
  const citations = Array.from(citedIds, (id) => {
    const source = sourcesById.get(id);
    if (!source) {
      throw new Error("OpenAI cited a source outside the retrieved context.");
    }
    return source;
  });

  if (output.status === "answered" && citations.length === 0) {
    throw new Error("OpenAI returned an answer without a source citation.");
  }

  return {
    status: output.status,
    answer: citations.length === 0 ? insufficientEvidenceAnswer : answer,
    citations,
    model: response.model,
  };
}
