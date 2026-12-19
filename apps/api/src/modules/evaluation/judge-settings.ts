import { z } from "zod";

export const judgeModels = ["gpt-6-luna", "gpt-6.1-terra"] as const;
export const supportedJudgeModel = z.enum(judgeModels);
export type JudgeModel = z.infer<typeof supportedJudgeModel>;

export const judgeSettings = {
  model: judgeModels[0],
  maxOutputTokens: 400,
  reasoningEffort: "none",
} as const;
