// The page lives in the URL hash (#/unit/0x…), so a receipt QR code can link straight to a unit.

import { useEffect, useState } from "react";

export type Route =
  | { page: "check"; unit: string }
  | { page: "institutions" }
  | { page: "about" };

export function parseRoute(hash: string): Route {
  const [page, arg = ""] = hash.replace(/^#\/?/, "").split("/");
  if (page === "unit") return { page: "check", unit: decodeURIComponent(arg) };
  if (page === "institutions") return { page: "institutions" };
  if (page === "about") return { page: "about" };
  return { page: "check", unit: "" };
}

export const unitHref = (id: string) => `#/unit/${encodeURIComponent(id)}`;

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}
