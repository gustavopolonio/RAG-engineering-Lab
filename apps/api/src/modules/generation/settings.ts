import { z } from "zod";

export const generationSettings = { model: "gpt-6-luna", maxOutputTokens: 400 } as const;
export const supportedGenerationModel = z.enum([generationSettings.model, "gpt-6.1-terra"]);
