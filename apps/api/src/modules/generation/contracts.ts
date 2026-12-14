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

export type GenerationTelemetry = {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  estimatedCost?: { amount: number; currency: string; pricingVersion: string };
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
  generate(request: GenerationRequest): Promise<GenerationResult>;
}
