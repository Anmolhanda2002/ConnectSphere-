import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

export const VISIBILITY = ["everyone", "contacts", "nobody"] as const;
export type Visibility = (typeof VISIBILITY)[number];

export interface UserSettingsDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  appearance: { mode: "light" | "dark" | "system"; accent: "blue" | "violet" | "emerald" | "rose" | "amber" };
  privacy: { lastSeen: Visibility; online: Visibility };
  notifications: {
    messages: boolean;
    groups: boolean;
    calls: boolean;
    reactions: boolean;
    sounds: boolean;
    previews: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const settingsSchema = new Schema<UserSettingsDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    appearance: {
      mode: { type: String, enum: ["light", "dark", "system"], default: "system" },
      accent: { type: String, enum: ["blue", "violet", "emerald", "rose", "amber"], default: "blue" },
    },
    privacy: {
      lastSeen: { type: String, enum: VISIBILITY, default: "everyone" },
      online: { type: String, enum: VISIBILITY, default: "everyone" },
    },
    notifications: {
      messages: { type: Boolean, default: true },
      groups: { type: Boolean, default: true },
      calls: { type: Boolean, default: true },
      reactions: { type: Boolean, default: true },
      sounds: { type: Boolean, default: true },
      previews: { type: Boolean, default: true },
    },
  },
  { timestamps: true, versionKey: false },
);

settingsSchema.index({ userId: 1 }, { unique: true });

export const UserSettingsModel = defineModel<UserSettingsDoc>("UserSettings", settingsSchema);
