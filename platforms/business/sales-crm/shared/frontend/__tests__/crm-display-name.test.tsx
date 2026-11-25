/**
 * CRM identity on the client: the name shown in the CRM is the server-provided CRM display name for THIS account, else the Apex
 * name. The Apex auth store (global identity) is never changed, so nothing outside Sales CRM sees a different name.
 */
import { act, renderHook } from "@testing-library/react";
import { useAuthStore } from "@apex/core-identity";
import { crmNameFor, useAuth } from "../api/auth-adapter";
import { useSalesCrmAccess } from "../api/sales-crm-access-api";

const entitlement = (displayName?: string | null) => ({
  hasWorkspaceAccess: true, status: "ACTIVE", accessSource: "ROLE", startsAt: null, expiresAt: null, functions: [], actions: ["crm.workspace.open"],
  scope: { level: "COMPANY", overridden: false }, evaluatedAt: "now", ...(displayName === undefined ? {} : { displayName }),
}) as any;

const signIn = (user: any) => act(() => { useAuthStore.setState({ user, token: "t", isAuthenticated: true, hasHydrated: true } as any); });
const grant = (userId: string | null, e: any) => act(() => { useSalesCrmAccess.setState({ userId, entitlement: e, state: "ready" } as any); });

afterEach(() => {
  act(() => { useSalesCrmAccess.setState({ userId: null, entitlement: null, state: "idle" } as any); useAuthStore.setState({ user: null, token: null, isAuthenticated: false } as any); });
});

describe("crmNameFor (the client-side name rule)", () => {
  it.each([
    ["Subrat SuperAdmin", "Subrat Admin"],
    ["Snehal P", "Snehal Pokharkar"],
    ["Vaishnavi", "Vaishnavi Bhandarkawthekar"],
  ])("%s is shown as %s", (apex, crm) => {
    expect(crmNameFor(apex, "u1", { userId: "u1", entitlement: { displayName: crm } })).toBe(crm);
  });
  it("falls back to the Apex name for no display name, blanks, another account's answer, or no answer", () => {
    expect(crmNameFor("Harshal Tilekar", "u1", { userId: "u1", entitlement: { displayName: null } })).toBe("Harshal Tilekar");
    expect(crmNameFor("Harshal Tilekar", "u1", { userId: "u1", entitlement: {} })).toBe("Harshal Tilekar");
    expect(crmNameFor("Harshal Tilekar", "u1", { userId: "u1", entitlement: { displayName: "   " } })).toBe("Harshal Tilekar");
    expect(crmNameFor("Harshal Tilekar", "u1", { userId: "someone-else", entitlement: { displayName: "Not Mine" } })).toBe("Harshal Tilekar");
    expect(crmNameFor("Harshal Tilekar", "u1", { userId: null, entitlement: null })).toBe("Harshal Tilekar");
    expect(crmNameFor("Harshal Tilekar", undefined, { userId: "u1", entitlement: { displayName: "X" } })).toBe("Harshal Tilekar");
  });
});

describe("useAuth in the CRM", () => {
  const subrat = { id: "u-subrat", name: "Subrat SuperAdmin", email: "subrat@technoedgels.com", role: { id: "r", name: "SUPER_ADMIN", level: 100 }, designation: "Founder" };

  it("exposes the CRM display name, the business position and the canonical role mapping", () => {
    signIn(subrat);
    grant("u-subrat", entitlement("Subrat Admin"));
    const { result } = renderHook(() => useAuth());
    expect(result.current.user).toMatchObject({ id: "u-subrat", name: "Subrat Admin", designation: "Founder", role: "SUPERADMIN" });
  });

  it("never changes the Apex identity in the global store", () => {
    signIn(subrat);
    grant("u-subrat", entitlement("Subrat Admin"));
    renderHook(() => useAuth());
    expect(useAuthStore.getState().user?.name).toBe("Subrat SuperAdmin");
  });

  it("uses the Apex name when the account has no display name, or while the CRM answer is for another account", () => {
    signIn({ ...subrat, id: "u-harshal", name: "Harshal Tilekar", role: { id: "r", name: "EMPLOYEE", level: 10 } });
    grant("u-harshal", entitlement(null));
    expect(renderHook(() => useAuth()).result.current.user?.name).toBe("Harshal Tilekar");
    grant("u-subrat", entitlement("Subrat Admin")); // a stale answer for a different account
    expect(renderHook(() => useAuth()).result.current.user?.name).toBe("Harshal Tilekar");
  });

  it("the display name never changes the mapped role: authority still comes from the canonical Apex role", () => {
    signIn({ ...subrat, id: "u-snehal", name: "Snehal P", role: { id: "r", name: "EMPLOYEE", level: 10 } });
    grant("u-snehal", entitlement("SUPER ADMIN Snehal"));
    expect(renderHook(() => useAuth()).result.current.user?.role).toBe("EMPLOYEE");
  });
});
