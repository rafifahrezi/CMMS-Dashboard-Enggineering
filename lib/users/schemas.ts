import { z } from "zod";
import { ROLES } from "@/lib/authorization/permissions";

const buildingIds = z.array(z.number().int().positive()).max(50);
const familyRestrictions = z.array(z.string().trim().min(1).max(120)).max(50);

export const createUserSchema = z
  .object({
    employeeCode: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(64)
      .regex(/^[a-z0-9._-]+$/, "Username hanya boleh huruf, angka, titik, minus, underscore"),
    roleCode: z.enum(ROLES),
    password: z.string().min(1).max(256).optional(),
    buildingIds: buildingIds.optional(),
    familyRestrictions: familyRestrictions.optional(),
  })
  .strict();

export const updateUserProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.email !== undefined, {
    message: "Minimal satu field harus diisi",
  });

export const updateUserAccessSchema = z
  .object({
    roleCode: z.enum(ROLES),
    buildingIds,
    familyRestrictions: familyRestrictions.optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean().optional(),
    isLocked: z.boolean().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict()
  .refine(
    (value) => value.isActive !== undefined || value.isLocked !== undefined,
    { message: "Minimal satu status harus diisi" },
  );

export const resetPasswordSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const revokeSessionsSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
