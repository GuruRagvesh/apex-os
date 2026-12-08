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
    ["Sudhir SuperAdmin", "Sudhir Admin"],
    ["Smita M", "Smita Mockwell"],
    ["Varsha", "Varsha Longsamplenameton"],
  ])("%s is shown as %s", (apex, crm) => {
    expect(crmNameFor(apex, "u1", { userId: "u1", entitlement: { displayName: crm } })).toBe(crm);
  });
  it("falls back to the Apex name for no display name, blanks, another account's answer, or no answer", () => {
    expect(crmNameFor("Hemant Exemplar", "u1", { userId: "u1", entitlement: { displayName: null } })).toBe("Hemant Exemplar");
    expect(crmNameFor("Hemant Exemplar", "u1", { userId: "u1", entitlement: {} })).toBe("Hemant Exemplar");
    expect(crmNameFor("Hemant Exemplar", "u1", { userId: "u1", entitlement: { displayName: "   " } })).toBe("Hemant Exemplar");
    expect(crmNameFor("Hemant Exemplar", "u1", { userId: "someone-else", entitlement: { displayName: "Not Mine" } })).toBe("Hemant Exemplar");
    expect(crmNameFor("Hemant Exemplar", "u1", { userId: null, entitlement: null })).toBe("Hemant Exemplar");
    expect(crmNameFor("Hemant Exemplar", undefined, { userId: "u1", entitlement: { displayName: "X" } })).toBe("Hemant Exemplar");
  });
});

describe("useAuth in the CRM", () => {
  const sudhir = { id: "u-sudhir", name: "Sudhir SuperAdmin", email: "sudhir@integration.invalid", role: { id: "r", name: "SUPER_ADMIN", level: 100 }, designation: "Founder" };

  it("exposes the CRM display name, the business position and the canonical role mapping", () => {
    signIn(sudhir);
    grant("u-sudhir", entitlement("Sudhir Admin"));
    const { result } = renderHook(() => useAuth());
    expect(result.current.user).toMatchObject({ id: "u-sudhir", name: "Sudhir Admin", designation: "Founder", role: "SUPERADMIN" });
  });

  it("never changes the Apex identity in the global store", () => {
    signIn(sudhir);
    grant("u-sudhir", entitlement("Sudhir Admin"));
    renderHook(() => useAuth());
    expect(useAuthStore.getState().user?.name).toBe("Sudhir SuperAdmin");
  });

  it("uses the Apex name when the account has no display name, or while the CRM answer is for another account", () => {
    signIn({ ...sudhir, id: "u-hemant", name: "Hemant Exemplar", role: { id: "r", name: "EMPLOYEE", level: 10 } });
    grant("u-hemant", entitlement(null));
    expect(renderHook(() => useAuth()).result.current.user?.name).toBe("Hemant Exemplar");
    grant("u-sudhir", entitlement("Sudhir Admin")); // a stale answer for a different account
    expect(renderHook(() => useAuth()).result.current.user?.name).toBe("Hemant Exemplar");
  });

  it("the display name never changes the mapped role: authority still comes from the canonical Apex role", () => {
    signIn({ ...sudhir, id: "u-smita", name: "Smita M", role: { id: "r", name: "EMPLOYEE", level: 10 } });
    grant("u-smita", entitlement("SUPER ADMIN Smita"));
    expect(renderHook(() => useAuth()).result.current.user?.role).toBe("EMPLOYEE");
  });
});
