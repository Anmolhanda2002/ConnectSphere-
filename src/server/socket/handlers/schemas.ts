import { z } from "zod";

export const id = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
export const clientMessageId = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/, "Invalid message id");
export const seq = z.number().int().nonnegative();
