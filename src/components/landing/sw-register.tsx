"use client";

import { useEffect } from "react";

export function SwRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const host = window.location.hostname;
    const isDevOrLocal =
      process.env.NODE_ENV !== "production" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "[::1]";

    if (isDevOrLocal) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});

      if ("caches" in window) {
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
      return;
    }

    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Failure stays silent so browser still renders normally.
    });
  }, []);

  return null;
}
