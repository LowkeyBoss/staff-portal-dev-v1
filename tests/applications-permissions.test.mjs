import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const permissions = load("src/lib/permissions.ts");
const catalog = load("src/config/permissions.catalog.ts");
const APPLICATION_PERMISSIONS = [
  "view:application_forms", "create:application_forms", "edit:application_forms", "publish:application_forms",
  "manage:application_availability", "manage:application_versions", "restore:application_versions",
  "view:application_submissions", "manage:application_submissions",
];

test("registered application permissions appear exactly once in Global and read-only catalogs", () => {
  const ids = catalog.ALL_PERMISSIONS.map((permission) => permission.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const permission of [...APPLICATION_PERMISSIONS, "view:staff_applications", "view:staff_applications_bypass"]) {
    assert.ok(permissions.PERMISSION_KEYS.includes(permission), `${permission} is a known fail-closed permission`);
    assert.equal(ids.filter((id) => id === permission).length, 1, `${permission} has one readable label and description`);
  }
  assert.deepEqual(catalog.PERMISSION_CATALOG.find((group) => group.id === "applications")?.items.map((item) => item.id), APPLICATION_PERMISSIONS);
});

test("role defaults separate form access, submission PII, consented history, and bypass", () => {
  const { ROLE_PERMISSIONS } = permissions;
  assert.equal(ROLE_PERMISSIONS.junior_mod.has("view:staff_applications"), false);
  assert.equal(ROLE_PERMISSIONS.senior_mod.has("view:staff_applications"), false);
  assert.equal(ROLE_PERMISSIONS.senior_mod.has("view:staff_applications_bypass"), false);
  assert.equal(ROLE_PERMISSIONS.admin.has("view:staff_applications_bypass"), false);
  assert.equal(ROLE_PERMISSIONS.admin.has("view:application_forms"), true);
  assert.equal(ROLE_PERMISSIONS.admin.has("view:application_submissions"), true);
  for (const permission of APPLICATION_PERMISSIONS) assert.equal(ROLE_PERMISSIONS.owner.has(permission), true);
});

test("Global Permission Manager overrides are authoritative, scoped, and fail closed for unknown keys", () => {
  const { evaluatePermission, isPermission, OWNER_ONLY, effectivePermissions, hasPermission, setPermissionOverrides } = permissions;
  const admin = { id: "PH-0002", role: "admin", status: "active" };
  assert.equal(isPermission("view:staff_applications_bypass"), true);
  assert.equal(isPermission("manage:imaginary_applications"), false);
  assert.equal(evaluatePermission({ id: "PH-0001", role: "owner", status: "active" }, "manage:imaginary_applications", []), false);
  assert.equal(evaluatePermission(admin, "view:staff_applications_bypass", []), false);
  assert.equal(evaluatePermission(admin, "view:staff_applications_bypass", [
    { scope: "rank", target: "admin", permission: "view:staff_applications_bypass", effect: "allow" },
  ]), true);
  assert.equal(evaluatePermission(admin, "view:staff_applications_bypass", [
    { scope: "rank", target: "admin", permission: "view:staff_applications_bypass", effect: "allow" },
    { scope: "user", target: "PH-0002", permission: "view:staff_applications_bypass", effect: "deny" },
  ]), false, "the existing user-level override precedence remains in force");
  assert.equal(evaluatePermission({ ...admin, status: "disabled" }, "view:staff_applications_bypass", [
    { scope: "user", target: "PH-0002", permission: "view:staff_applications_bypass", effect: "allow" },
  ]), false);
  assert.ok(OWNER_ONLY.every((permission) => !APPLICATION_PERMISSIONS.includes(permission)));

  setPermissionOverrides([{ scope: "user", target: admin.id, permission: "view:staff_applications_bypass", effect: "allow" }]);
  assert.equal(hasPermission(admin, "view:staff_applications_bypass"), true);
  assert.ok(effectivePermissions(admin).includes("view:staff_applications_bypass"), "the read-only settings view must use the same override system");
  setPermissionOverrides([]);
});
