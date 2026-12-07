"use client";

import { useEffect, useState } from "react";

export const SALES_CRM_SHELL_SEARCH_EVENT = "salescrm:shell-search";

interface ShellSearchDetail {
  pathname: string;
  query: string;
}

const cleanQuery = (value: unknown) => (typeof value === "string" ? value.slice(0, 200) : "");

const queryFromLocation = () => {
  if (typeof window === "undefined") return "";
  return cleanQuery(new URLSearchParams(window.location.search).get("search"));
};

/**
 * Keeps a page's real search control in step with the workspace Topbar. The URL remains the reload/share source of truth;
 * the event applies same-page searches immediately without remounting the page.
 */
export function useSalesCrmShellSearch(pathname: string) {
  const [search, setSearch] = useState(queryFromLocation);

  useEffect(() => {
    const apply = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ShellSearchDetail>>).detail;
      if (detail?.pathname !== pathname) return;
      setSearch(cleanQuery(detail.query));
    };
    window.addEventListener(SALES_CRM_SHELL_SEARCH_EVENT, apply);
    return () => window.removeEventListener(SALES_CRM_SHELL_SEARCH_EVENT, apply);
  }, [pathname]);

  return [search, setSearch] as const;
}

export function dispatchSalesCrmShellSearch(pathname: string, query: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ShellSearchDetail>(SALES_CRM_SHELL_SEARCH_EVENT, {
    detail: { pathname, query: cleanQuery(query) },
  }));
}
