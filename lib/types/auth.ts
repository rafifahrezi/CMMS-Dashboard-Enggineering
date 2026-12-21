import type { RoleCode } from "@/lib/authorization/permissions";

/**
 * Server-verified identity + authorization context.
 * Always built from the database session/user/role rows; never from client input.
 */
export type AuthContext = {
  sessionId: number;
  userId: number;
  employeeCode: string;
  name: string;
  email: string;
  username: string;
  role: RoleCode;
  permissions: string[];
  /** ADMIN and CHIEF have unrestricted building scope. */
  globalBuildingScope: boolean;
  /** Assigned building ids for non-global roles. Empty => no building access. */
  buildingIds: number[];
  /** Optional equipment-family restriction. Empty => no extra family restriction. */
  familyRestrictions: string[];
  mfaVerified: boolean;
  rememberMe: boolean;
};

export type UserRoleSummary = {
  id: number;
  code: RoleCode;
  name: string;
};
