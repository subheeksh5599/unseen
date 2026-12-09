import { useSyncExternalStore } from "react";

export const ROUTES = ["receive", "pay", "disclose", "verify"] as const;
export type Route = (typeof ROUTES)[number];

function current(): Route {
  const h = location.hash.replace(/^#\/?/, "").split("?")[0] as Route;
  return (ROUTES as readonly string[]).includes(h) ? h : "receive";
}

const subscribe = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
};

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, current, () => "receive");
}

export const go = (r: Route) => {
  location.hash = `#/${r}`;
};
