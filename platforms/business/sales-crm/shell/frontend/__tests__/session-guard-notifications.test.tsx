/**
 * WP-20 E-6 repair: when the person leaves the workspace because access ended, the shared Apex notification queries must not
 * keep a Sales CRM row they fetched earlier. The real guard hook and a real QueryClient are used; `QueryObserver`s stand in
 * for a mounted bell (an active observer is what makes a reset refetch). Only the router is replaced.
 *   N1 both exact keys are refreshed, and only those two
 *   N2 the stale row cannot be read or opened after revocation, not even while the read is pending
 *   N3 the server's answer is what remains: valid rows and the unread count come back from it
 *   N4 unrelated Apex queries and CRM-purge behaviour are untouched
 *   N5 leaving twice is one refresh
 *   N6 a response to a question asked before the revocation cannot repopulate the row
 *   N7 a failed refresh leaves nothing stale to show
 *   N8 account switch and sign-out do not change what the guard does to notifications
 */
import { readFileSync } from "fs";
import { join } from "path";
import { act, renderHook } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { useAuthStore } from "@apex/core-identity";
import { refreshSharedNotificationQueries, useSalesCrmSessionGuard } from "../lib/use-session-guard";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));

const CRM_ROW = { id: "n-crm", title: "New lead assigned", entityType: "sales_crm", link: "/sales-crm/leads?leadId=l1", isRead: false };
const APEX_ROW = { id: "n-apex", title: "Closure gate notice", entityType: "announcement", link: "/dashboard", isRead: false };
const ACCESS_ROW = { id: "n-acc", title: "Sales CRM access removed", entityType: "SalesCrmAccess", link: "/sales-crm", isRead: false };

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const user = (id: string) => ({ id, email: `${id}@x.test`, name: id, role: { id: "r", name: "EMPLOYEE", level: 4 } }) as any;

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const notify = jest.fn();
  const hook = renderHook(() => useSalesCrmSessionGuard({ notify }), { wrapper });
  return { client, notify, hook };
}

/** A mounted bell: observers for the two shared queries whose server answers are controlled by the test. */
function mountBell(client: QueryClient, answers: { list: jest.Mock; count: jest.Mock }) {
  const list = new QueryObserver(client, { queryKey: ["notifications"], queryFn: () => answers.list(), staleTime: 30_000 });
  const count = new QueryObserver(client, { queryKey: ["notifications-count"], queryFn: () => answers.count() });
  const stops = [list.subscribe(() => undefined), count.subscribe(() => undefined)];
  return { list, count, unmount: () => stops.forEach((stop) => stop()) };
}

beforeEach(() => {
  replace.mockClear();
  useAuthStore.setState({ user: user("u1"), token: "tok", isAuthenticated: true } as any);
});

describe("N1 exact keys", () => {
  it("refreshes ['notifications'] and ['notifications-count'], and no other key that merely starts with them", async () => {
    const { client, hook } = setup();
    const answers = { list: jest.fn().mockResolvedValue([APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 1 }) };
    mountBell(client, answers);
    client.setQueryData(["notifications", "filtered"], [CRM_ROW]);
    client.setQueryData(["notifications-count", "x"], { count: 9 });
    await settle();
    answers.list.mockClear(); answers.count.mockClear();

    act(() => hook.result.current.leaveWorkspace("gone"));
    await settle();

    expect(answers.list).toHaveBeenCalledTimes(1);
    expect(answers.count).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(["notifications", "filtered"])).toEqual([CRM_ROW]);
    expect(client.getQueryData(["notifications-count", "x"])).toEqual({ count: 9 });
  });

  it("the helper itself takes only resetQueries and asks for exact keys", () => {
    const resetQueries = jest.fn().mockResolvedValue(undefined);
    refreshSharedNotificationQueries({ resetQueries } as any);
    expect(resetQueries.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: ["notifications"], exact: true },
      { queryKey: ["notifications-count"], exact: true },
    ]);
  });
});

describe("N2 the stale row is unreadable at once", () => {
  it("is gone from the cache and from the observer the moment leaveWorkspace returns, while the refetch is still pending", async () => {
    const { client, hook } = setup();
    let release!: (rows: unknown[]) => void;
    const answers = { list: jest.fn().mockResolvedValue([CRM_ROW, APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 2 }) };
    const bell = mountBell(client, answers);
    await settle();
    expect(bell.list.getCurrentResult().data).toEqual([CRM_ROW, APEX_ROW]);

    answers.list.mockImplementation(() => new Promise((resolve) => { release = resolve as any; }));
    act(() => hook.result.current.leaveWorkspace("gone"));

    // synchronously, before any await: nothing to open
    expect(client.getQueryData(["notifications"])).toBeUndefined();
    expect(bell.list.getCurrentResult().data).toBeUndefined();
    expect(JSON.stringify(client.getQueryCache().findAll({ queryKey: ["notifications"] }).map((q) => q.state.data))).not.toContain("sales_crm");

    await settle();
    expect(bell.list.getCurrentResult().isPending).toBe(true); // still waiting on the server, still nothing shown
    expect(bell.list.getCurrentResult().data).toBeUndefined();
    act(() => release([APEX_ROW]));
    await settle();
  });

  it("a bell that mounts after the redirect (Apex Home) finds no stale rows and asks the server", async () => {
    const { client, hook } = setup();
    client.setQueryData(["notifications"], [CRM_ROW, APEX_ROW]);
    client.setQueryData(["notifications-count"], { count: 2 });
    act(() => hook.result.current.leaveWorkspace("gone"));
    expect(client.getQueryData(["notifications"])).toBeUndefined();

    const answers = { list: jest.fn().mockResolvedValue([APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 1 }) };
    const bell = mountBell(client, answers);
    expect(bell.list.getCurrentResult().data).toBeUndefined();
    await settle();
    expect(answers.list).toHaveBeenCalledTimes(1);
    expect(bell.list.getCurrentResult().data).toEqual([APEX_ROW]);
  });
});

describe("N3 the server stays the authority", () => {
  it("keeps whatever the server returns (valid Apex rows, access notices) and the refreshed unread count", async () => {
    const { client, hook } = setup();
    const answers = { list: jest.fn().mockResolvedValue([CRM_ROW, APEX_ROW, ACCESS_ROW]), count: jest.fn().mockResolvedValue({ count: 3 }) };
    const bell = mountBell(client, answers);
    await settle();

    answers.list.mockResolvedValue([APEX_ROW, ACCESS_ROW]); // what the server returns once access is gone
    answers.count.mockResolvedValue({ count: 2 });
    act(() => hook.result.current.leaveWorkspace("gone"));
    await settle();

    expect(bell.list.getCurrentResult().data).toEqual([APEX_ROW, ACCESS_ROW]);
    expect(bell.count.getCurrentResult().data).toEqual({ count: 2 });
  });

  it("does not filter by entity type on the client: a row the server still returns is shown as returned", async () => {
    const { client, hook } = setup();
    const answers = { list: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue({ count: 0 }) };
    const bell = mountBell(client, answers);
    await settle();
    answers.list.mockResolvedValue([CRM_ROW]);
    act(() => hook.result.current.leaveWorkspace("gone"));
    await settle();
    expect(bell.list.getCurrentResult().data).toEqual([CRM_ROW]);
    expect(readFileSync(join(__dirname, "..", "lib", "use-session-guard.ts"), "utf8")).not.toMatch(/entityType|sales_crm/);
  });
});

describe("N4 nothing unrelated is touched; the existing leave behaviour is unchanged", () => {
  it("keeps unrelated Apex data and never refetches it, still purges CRM queries, notifies once and replaces with /dashboard", async () => {
    const { client, hook, notify } = setup();
    const projects = jest.fn().mockResolvedValue(["p"]);
    const overview = jest.fn().mockResolvedValue({ ok: true });
    const apexObservers = [
      new QueryObserver(client, { queryKey: ["projects"], queryFn: projects, staleTime: Infinity }),
      new QueryObserver(client, { queryKey: ["dashboard-overview"], queryFn: overview, staleTime: Infinity }),
    ].map((observer) => observer.subscribe(() => undefined));
    client.setQueryData(["sales-crm", "leads", "u1"], { rows: [{ company: "Alpha Co" }] });
    mountBell(client, { list: jest.fn().mockResolvedValue([APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 1 }) });
    await settle();
    projects.mockClear(); overview.mockClear();

    act(() => hook.result.current.leaveWorkspace("Your Sales CRM access has ended."));
    await settle();

    expect(client.getQueryData(["projects"])).toEqual(["p"]);
    expect(client.getQueryData(["dashboard-overview"])).toEqual({ ok: true });
    expect(projects).not.toHaveBeenCalled();
    expect(overview).not.toHaveBeenCalled();
    expect(client.getQueryData(["sales-crm", "leads", "u1"])).toBeUndefined();
    expect(client.getQueryCache().findAll({ queryKey: ["sales-crm"] })).toHaveLength(0);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Your Sales CRM access has ended.");
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/dashboard");
    apexObservers.forEach((stop) => stop());
  });
});

describe("N5 idempotent", () => {
  it("leaving twice refreshes once, notifies once and redirects once", async () => {
    const { client, hook, notify } = setup();
    const answers = { list: jest.fn().mockResolvedValue([APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 1 }) };
    mountBell(client, answers);
    await settle();
    answers.list.mockClear(); answers.count.mockClear();

    act(() => { hook.result.current.leaveWorkspace("a"); hook.result.current.leaveWorkspace("b"); });
    await settle();

    expect(answers.list).toHaveBeenCalledTimes(1);
    expect(answers.count).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

describe("N6 a late answer to an earlier question", () => {
  it("a list response that was in flight before the revocation cannot put the CRM row back", async () => {
    const { client, hook } = setup();
    let releaseOld!: (rows: unknown[]) => void;
    const answers = {
      list: jest.fn().mockImplementationOnce(() => new Promise((resolve) => { releaseOld = resolve as any; })).mockResolvedValue([APEX_ROW]),
      count: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const bell = mountBell(client, answers); // the first list read is now in flight, asked while access was still valid
    await settle();
    expect(answers.list).toHaveBeenCalledTimes(1);

    act(() => hook.result.current.leaveWorkspace("gone")); // revocation: the in-flight read is cancelled and a new one is asked
    await settle();
    expect(bell.list.getCurrentResult().data).toEqual([APEX_ROW]);

    act(() => releaseOld([CRM_ROW, APEX_ROW])); // the old answer finally arrives
    await settle();

    expect(bell.list.getCurrentResult().data).toEqual([APEX_ROW]);
    expect(JSON.stringify(client.getQueryData(["notifications"]))).not.toContain("sales_crm");
  });

  it("an old count response cannot overwrite the refreshed unread count", async () => {
    const { client, hook } = setup();
    let releaseOld!: (value: unknown) => void;
    const answers = {
      list: jest.fn().mockResolvedValue([APEX_ROW]),
      count: jest.fn().mockImplementationOnce(() => new Promise((resolve) => { releaseOld = resolve; })).mockResolvedValue({ count: 1 }),
    };
    const bell = mountBell(client, answers);
    await settle();
    act(() => hook.result.current.leaveWorkspace("gone"));
    await settle();
    act(() => releaseOld({ count: 5 }));
    await settle();
    expect(bell.count.getCurrentResult().data).toEqual({ count: 1 });
  });
});

describe("N7 fail closed", () => {
  it("when the authoritative read fails, the stale CRM row is still gone and does not return", async () => {
    const { client, hook } = setup();
    const answers = { list: jest.fn().mockResolvedValue([CRM_ROW, APEX_ROW]), count: jest.fn().mockResolvedValue({ count: 2 }) };
    const bell = mountBell(client, answers);
    await settle();

    answers.list.mockRejectedValue(new Error("network down"));
    answers.count.mockRejectedValue(new Error("network down"));
    act(() => hook.result.current.leaveWorkspace("gone"));
    await settle();

    expect(bell.list.getCurrentResult().data).toBeUndefined();
    expect(bell.list.getCurrentResult().isError).toBe(true);
    expect(client.getQueryData(["notifications"])).toBeUndefined();
    expect(client.getQueryData(["notifications-count"])).toBeUndefined();
    expect(replace).toHaveBeenCalledWith("/dashboard"); // leaving is never blocked by a failed read
  });
});

describe("N8 account switch and sign-out", () => {
  it("a change of account purges CRM queries as before and does not itself touch the notification queries", async () => {
    const { client } = setup();
    client.setQueryData(["sales-crm", "leads", "u1"], { rows: [] });
    client.setQueryData(["notifications"], [APEX_ROW]);
    client.setQueryData(["notifications-count"], { count: 1 });

    act(() => useAuthStore.setState({ user: user("u2"), token: "tok2" } as any));
    await settle();

    expect(client.getQueryData(["sales-crm", "leads", "u1"])).toBeUndefined();
    expect(client.getQueryData(["notifications"])).toEqual([APEX_ROW]); // the app's own session boundary clears them on the same event
    expect(client.getQueryData(["notifications-count"])).toEqual({ count: 1 });
    expect(replace).not.toHaveBeenCalled();
  });

  it("sign-out purges CRM queries only; no redirect or notice comes from the guard", async () => {
    const { client, notify } = setup();
    client.setQueryData(["sales-crm", "dashboard"], { n: 1 });
    act(() => useAuthStore.setState({ user: null, token: null, isAuthenticated: false } as any));
    await settle();
    expect(client.getQueryData(["sales-crm", "dashboard"])).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
