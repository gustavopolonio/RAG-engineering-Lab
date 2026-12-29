"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** Keeps selections in the address, so a reload or a shared link opens the same item. */
export function useSelection() {
  const pathname = usePathname();
  const parameters = useSearchParams();
  const select = useCallback(
    (values: Record<string, string>) => {
      const next = new URLSearchParams(window.location.search);
      for (const [name, value] of Object.entries(values)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      const query = next.toString();
      window.history.replaceState(null, "", query ? pathname + "?" + query : pathname);
    },
    [pathname],
  );
  return { selection: (name: string) => parameters.get(name) ?? "", select };
}
