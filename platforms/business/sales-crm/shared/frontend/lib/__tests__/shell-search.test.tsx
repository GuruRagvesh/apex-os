import { act, renderHook } from "@testing-library/react";
import { dispatchSalesCrmShellSearch, SALES_CRM_SHELL_SEARCH_EVENT, useSalesCrmShellSearch } from "../shell-search";

describe("Sales CRM shell search bridge", () => {
  beforeEach(() => window.history.replaceState({}, "", "/sales-crm/clients"));

  it("starts from the reload-safe URL value", () => {
    window.history.replaceState({}, "", "/sales-crm/clients?search=Acme+India");
    const { result } = renderHook(() => useSalesCrmShellSearch("/sales-crm/clients"));
    expect(result.current[0]).toBe("Acme India");
  });

  it("applies a same-page shell search immediately", () => {
    const { result } = renderHook(() => useSalesCrmShellSearch("/sales-crm/clients"));
    act(() => dispatchSalesCrmShellSearch("/sales-crm/clients", "Zenith"));
    expect(result.current[0]).toBe("Zenith");
  });

  it("ignores another page and malformed detail, and caps an accepted query", () => {
    const { result } = renderHook(() => useSalesCrmShellSearch("/sales-crm/clients"));
    act(() => dispatchSalesCrmShellSearch("/sales-crm/deals", "wrong page"));
    expect(result.current[0]).toBe("");
    act(() => window.dispatchEvent(new CustomEvent(SALES_CRM_SHELL_SEARCH_EVENT, { detail: { pathname: "/sales-crm/clients", query: 123 } })));
    expect(result.current[0]).toBe("");
    act(() => dispatchSalesCrmShellSearch("/sales-crm/clients", "x".repeat(250)));
    expect(result.current[0]).toHaveLength(200);
  });
});
