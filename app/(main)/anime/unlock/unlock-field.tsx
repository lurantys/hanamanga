"use client";

import { useEffect, useRef } from "react";

/** An invite link may carry the code after "#", which browsers never send to the server's logs. */
export function UnlockField() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const code = decodeURIComponent(window.location.hash.slice(1));
    if (!code || !ref.current) return;
    ref.current.value = code;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    ref.current.form?.requestSubmit();
  }, []);
  return (
    <input
      ref={ref} name="code" type="password" required autoComplete="current-password" aria-label="Invite code" placeholder="Invite code"
      className="mt-5 w-full rounded-full border border-white/10 bg-zinc-950/60 px-5 py-3 text-center text-[16px] text-zinc-100 outline-none transition-colors duration-200 placeholder:text-zinc-500 focus:border-red-400/50"
    />
  );
}
