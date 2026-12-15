import type { Role, User } from "./types";

export type Permission =
  | "dashboard.view"
  | "claims.view"
  | "claims.create"
  | "claims.work"
  | "claims.assign"
  | "documents.review"
  | "flags.view"
  | "flags.review"
  | "decisions.record"
  | "decisions.review"
  | "reserves.set"
  | "payments.view"
  | "payments.draft"
  | "payments.approve"
  | "payments.reconcile"
  | "customers.view"
  | "customers.edit"
  | "policies.service"
  | "comms.send"
  | "comms.view"
  | "reports.view"
  | "audit.view"
  | "ai.runs.view"
  | "settings.manage"
  | "workspace.reset"
  | "portal.customer";

const STAFF: Role[] = ["admin", "manager", "handler", "policy", "service", "compliance"];

export const MATRIX: Record<Permission, Role[]> = {
  "dashboard.view": STAFF,
  "claims.view": ["admin", "manager", "handler", "service", "compliance", "policy"],
  "claims.create": ["manager", "handler", "service"],
  "claims.work": ["manager", "handler"],
  "claims.assign": ["manager"],
  "documents.review": ["manager", "handler"],
  "flags.view": ["admin", "manager", "handler", "compliance"],
  "flags.review": ["manager", "handler", "compliance"],
  "decisions.record": ["manager", "handler"],
  "decisions.review": ["compliance"],
  "reserves.set": ["manager", "handler"],
  "payments.view": ["admin", "manager", "handler", "compliance"],
  "payments.draft": ["manager", "handler"],
  "payments.approve": ["manager", "handler"],
  "payments.reconcile": ["admin", "manager"],
  "customers.view": STAFF,
  "customers.edit": ["policy", "service"],
  "policies.service": ["policy"],
  "comms.send": ["manager", "handler", "service", "policy"],
  "comms.view": STAFF,
  "reports.view": ["admin", "manager", "compliance"],
  "audit.view": ["admin", "compliance"],
  "ai.runs.view": ["admin", "manager", "compliance"],
  "settings.manage": ["admin"],
  "workspace.reset": ["admin"],
  "portal.customer": ["customer"],
};

export function can(user: Pick<User, "role"> | null | undefined, perm: Permission): boolean {
  return Boolean(user && MATRIX[perm].includes(user.role));
}

export class PermissionError extends Error {
  constructor(public perm: Permission) {
    super(`Permission denied: ${perm}`);
    this.name = "PermissionError";
  }
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Operations administrator",
  manager: "Claims manager",
  handler: "Claims handler",
  policy: "Policy servicing officer",
  service: "Customer service",
  compliance: "Compliance reviewer",
  customer: "Customer",
};

export const ROLE_HOME: Record<Role, string> = {
  admin: "/console",
  manager: "/console",
  handler: "/console/claims?view=mine",
  policy: "/console/policies",
  service: "/console/customers",
  compliance: "/console/review",
  customer: "/portal",
};

export const isStaff = (u: Pick<User, "role"> | null | undefined) => Boolean(u && STAFF.includes(u.role));

export const PERM_GROUPS: { label: string; perms: Permission[] }[] = [
  { label: "Claims", perms: ["dashboard.view", "claims.view", "claims.create", "claims.work", "claims.assign", "documents.review"] },
  { label: "Review & decisions", perms: ["flags.view", "flags.review", "decisions.record", "decisions.review"] },
  { label: "Reserves & payments", perms: ["reserves.set", "payments.view", "payments.draft", "payments.approve", "payments.reconcile"] },
  { label: "Customers & policies", perms: ["customers.view", "customers.edit", "policies.service", "comms.send", "comms.view"] },
  { label: "Oversight", perms: ["reports.view", "audit.view", "ai.runs.view", "settings.manage", "workspace.reset", "portal.customer"] },
];
