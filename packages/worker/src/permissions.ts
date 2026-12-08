/**
 * Role-based access control, shared by Better Auth's organization plugin (member/invitation management)
 * and by our own admin API (sites, consent log, stats). One source of truth – the dashboard only hides
 * buttons; the Worker enforces every permission on every route.
 *
 *  owner  – everything, incl. deleting the organization and sites
 *  admin  – everything except deleting the organization; manages members & invitations
 *  editor – edit site config/texts/theming, publish (incl. policy bump), read logs/stats/export
 *  viewer – read sites, stats and the consent log (no export – exports contain proof records)
 */
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, ownerAc } from "better-auth/plugins/organization/access";

export const statements = {
  ...defaultStatements,
  site: ["create", "read", "update", "publish", "delete"],
  consent: ["read", "export"],
  stats: ["read"],
  scan: ["import"],
} as const;

export const ac = createAccessControl(statements);

const siteAll = { site: ["create", "read", "update", "publish", "delete"], consent: ["read", "export"], stats: ["read"], scan: ["import"] } as const;

export const roles = {
  owner: ac.newRole({ ...ownerAc.statements, ...siteAll }),
  admin: ac.newRole({ ...adminAc.statements, ...siteAll }),
  editor: ac.newRole({ site: ["read", "update", "publish"], consent: ["read", "export"], stats: ["read"], scan: ["import"] }),
  viewer: ac.newRole({ site: ["read"], consent: ["read"], stats: ["read"] }),
};

export type RoleName = keyof typeof roles;
export const ROLE_NAMES = Object.keys(roles) as RoleName[];
type Stmts = typeof statements;
export type Permission = { [K in keyof Stmts]?: Array<Stmts[K][number]> };

/** Better Auth stores multiple roles comma-separated; any role granting the permission is enough. */
export function can(roleField: string | null | undefined, perm: Permission): boolean {
  if (!roleField) return false;
  return roleField
    .split(",")
    .map((r) => r.trim())
    .some((r) => {
      const role = (roles as Record<string, (typeof roles)[RoleName]>)[r];
      return !!role && role.authorize(perm as never).success;
    });
}
