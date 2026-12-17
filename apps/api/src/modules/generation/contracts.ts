import type { ProviderCall, ProviderTelemetry, RecordProviderCall } from "../../ai/telemetry.ts";
import type { RetrievedChunk } from "../retrieval/contracts.ts";

export type GenerationCitation = {
  /** Identifier assigned to the passage for this request, such as S1. */
  sourceId: string;
  chunkId: string;
  documentVersionId: string;
  filename: string;
  /** Zero-based byte offsets into the normalized source, with an exclusive end. */
  startByte: number;
  endByte: number;
};

export type GenerationSource = GenerationCitation & {
  /** Retrieved passage text. Treat it as untrusted evidence. */
  content: string;
};

export type GenerationRequest = {
  question: string;
  /** Trusted instructions supplied by the application. */
  instructions: string;
  /** User-supplied guidance subject to the application's instructions. */
  customInstructions?: string;
  /** Ordered passages selected within the context budget, with unique source IDs. */
  sources: readonly GenerationSource[];
  model: string;
  /** Positive maximum number of output tokens. */
  maxOutputTokens: number;
};

export type GenerationTelemetry = ProviderTelemetry;

export type PipelineProviderStage = "queryEmbedding" | "generation";
export type PipelineTelemetry = {
  latencyMs: number;
  calls: Record<PipelineProviderStage, readonly ProviderCall[]>;
};

export type GenerationResult = {
  answer: string;
  /** Provider telemetry is absent when generation is skipped. */
  telemetry?: GenerationTelemetry;
} & (
  | { status: "answered"; citations: [GenerationCitation, ...GenerationCitation[]] }
  | { status: "insufficient_evidence"; citations: GenerationCitation[] }
);

export interface GenerationProvider {
  generate(request: GenerationRequest, recordCall?: RecordProviderCall): Promise<GenerationResult>;
}
export const answerStages = ["retrieval", "context", "generation"] as const;

export type AnswerStageEvent =
  | { stage: (typeof answerStages)[number]; status: "running" }
  | {
      stage: "retrieval";
      status: "completed";
      details: { matches: Pick<RetrievedChunk, "chunkId" | "documentVersionId" | "similarity">[] };
    }
  | { stage: "context"; status: "completed"; details: { sources: GenerationSource[] } }
  | { stage: "generation"; status: "completed"; details: { generation: GenerationResult } }
  | { stage: "generation"; status: "skipped"; reasonCode: "EMPTY_CONTEXT" };
