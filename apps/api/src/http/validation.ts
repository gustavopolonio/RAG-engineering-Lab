import { z } from "zod";

export const resourceNameInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .refine((name) => !name.includes("\u0000")),
});

export const resourceId = z.uuid();
