import { z } from "zod";

/** Shared by API routes (server-side validation) and forms (instant feedback). */

export const nameSchema = z.string().trim().min(1, "Enter your name").max(60, "Keep it under 60 characters");

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "At least 3 characters")
  .max(30, "At most 30 characters")
  .regex(/^[a-z0-9_][a-z0-9_.]*$/, "Use letters, numbers, underscores and dots");

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid e-mail address"));

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "At most 128 characters")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

export const registerSchema = z.object({
  name: nameSchema,
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(1, "Enter your e-mail or username").max(254),
  password: z.string().min(1, "Enter your password").max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "This link is invalid");

export const resetPasswordSchema = z.object({ token: tokenSchema, password: passwordSchema });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password").max(128),
  newPassword: passwordSchema,
});

export const confirmPasswordSchema = z.object({ password: z.string().min(1, "Enter your password").max(128) });

export const profileSchema = z.object({
  name: nameSchema.optional(),
  username: usernameSchema.optional(),
  bio: z.string().trim().max(200, "At most 200 characters").optional(),
  statusMessage: z.string().trim().max(100, "At most 100 characters").optional(),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[+0-9 ()-]*$/, "Use digits, spaces, +, - and parentheses")
    .nullable()
    .optional(),
  avatarAttachmentId: z.string().regex(/^[a-f0-9]{24}$/i).nullable().optional(),
});
export type ProfileInput = z.infer<typeof profileSchema>;

const visibility = z.enum(["everyone", "contacts", "nobody"]);

export const settingsSchema = z.object({
  appearance: z
    .object({
      mode: z.enum(["light", "dark", "system"]).optional(),
      accent: z.enum(["blue", "violet", "emerald", "rose", "amber"]).optional(),
    })
    .optional(),
  privacy: z.object({ lastSeen: visibility.optional(), online: visibility.optional() }).optional(),
  notifications: z
    .object({
      messages: z.boolean().optional(),
      groups: z.boolean().optional(),
      calls: z.boolean().optional(),
      reactions: z.boolean().optional(),
      sounds: z.boolean().optional(),
      previews: z.boolean().optional(),
    })
    .optional(),
});
export type SettingsInput = z.infer<typeof settingsSchema>;
