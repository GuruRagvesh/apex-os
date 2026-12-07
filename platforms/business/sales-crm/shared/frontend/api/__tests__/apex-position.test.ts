/**
 * The signed-in person's position in the Sales CRM auth adapter and the /auth/me sync.
 */
import { apexPositionOf } from "../auth-adapter";

const meResponse = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (url: string) => ({ then: (ok: any) => ok({ data: meResponse(url) }) }) },
  unwrap: (promise: any) => Promise.resolve(promise).then((r: any) => r.data ?? r),
}));

import { useAuthStore } from "@apex/core-identity";
import { useSalesCrmAccess } from "../sales-crm-access-api";

describe("apexPositionOf", () => {
  it("prefers the server-resolved position and trims it", () => {
    expect(apexPositionOf({ position: "  Chief Executive Officer ", designation: "ignored raw" })).toBe("Chief Executive Officer");
  });
  it("an explicit null position is respected (Apex has none): the raw designation is not consulted", () => {
    expect(apexPositionOf({ position: null, designation: "stale" })).toBeNull();
  });
  it("a session stored before the server sent `position` falls back to the trimmed stored designation", () => {
    expect(apexPositionOf({ designation: " Sales Executive " })).toBe("Sales Executive");
  });
  it("blank values are missing", () => {
    for (const value of ["", "   ", null, undefined]) expect(apexPositionOf({ position: value as any })).toBeNull();
    expect(apexPositionOf({})).toBeNull();
  });
  it("never derives a position from a role, CRM label or function", () => {
    const user: any = { designation: null, position: null, role: { name: "SUPER_ADMIN" }, roleLabel: "Sales Head", functions: ["LEADERSHIP"] };
    expect(apexPositionOf(user)).toBeNull();
  });
});

describe("/auth/me refresh keeps the signed-in user's position current", () => {
  const profile = (over: Record<string, unknown> = {}) => ({ id: "u1", designation: "Sales Executive", position: "Sales Executive", salesCrm: { hasWorkspaceAccess: true, status: "ACTIVE", actions: ["crm.workspace.open"], functions: [], scope: { level: "OWN" } }, ...over });
  const signIn = (user: Record<string, unknown> = {}) => useAuthStore.setState({ user: { id: "u1", email: "a@x.test", name: "Asha", role: { id: "r", name: "EMPLOYEE", level: 5 }, designation: "Sales Executive", position: "Sales Executive", ...user } as any, token: "t", isAuthenticated: true });

  beforeEach(() => { meResponse.mockReset(); useSalesCrmAccess.getState().clear(); signIn(); });

  it("an approved position change appears after the next refresh, without signing in again or editing CRM membership", async () => {
    meResponse.mockReturnValue(profile({ designation: "Senior Sales Executive", position: "Senior Sales Executive" }));
    await useSalesCrmAccess.getState().refresh("u1");
    expect(useAuthStore.getState().user?.position).toBe("Senior Sales Executive");
    expect(useAuthStore.getState().user?.designation).toBe("Senior Sales Executive");
  });

  it("a removed position clears it (it does not keep showing the old one)", async () => {
    meResponse.mockReturnValue(profile({ designation: null, position: null }));
    await useSalesCrmAccess.getState().refresh("u1");
    expect(useAuthStore.getState().user?.position).toBeNull();
  });

  it("an answer for a different account never changes the signed-in user's position", async () => {
    meResponse.mockReturnValue(profile({ id: "someone-else", position: "Chief Executive Officer", designation: "Chief Executive Officer" }));
    await useSalesCrmAccess.getState().refresh("u1");
    expect(useAuthStore.getState().user?.position).toBe("Sales Executive");
  });

  it("writes nothing when the value is unchanged, and makes exactly one /auth/me call per refresh (no extra per-page request)", async () => {
    const update = jest.spyOn(useAuthStore.getState(), "updateUser");
    meResponse.mockReturnValue(profile());
    await useSalesCrmAccess.getState().refresh("u1");
    expect(update).not.toHaveBeenCalled();
    expect(meResponse).toHaveBeenCalledTimes(1);
    update.mockRestore();
  });

  it("an answer that does not mention the position fields never wipes the stored one (partial or older server)", async () => {
    meResponse.mockReturnValue({ id: "u1", salesCrm: { hasWorkspaceAccess: true, status: "ACTIVE", actions: ["crm.workspace.open"], functions: [], scope: { level: "OWN" } } });
    await useSalesCrmAccess.getState().refresh("u1");
    expect(useAuthStore.getState().user).toMatchObject({ designation: "Sales Executive", position: "Sales Executive" });
  });

  it("keeps the rest of the stored session intact (token, name, role) when it updates the position", async () => {
    meResponse.mockReturnValue(profile({ designation: "Lead", position: "Lead" }));
    await useSalesCrmAccess.getState().refresh("u1");
    const state = useAuthStore.getState();
    expect(state.token).toBe("t");
    expect(state.isAuthenticated).toBe(true);
    expect(state.user).toMatchObject({ name: "Asha", role: { name: "EMPLOYEE" }, position: "Lead" });
  });
});
