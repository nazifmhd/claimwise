"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Toaster } from "./ui";
import { GuidedTour } from "./guided-tour";

export function Providers({ children }: { children: React.ReactNode }) {
  // Render only after the workspace has been read from storage, so server and
  // client markup never disagree.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const unsub = useStore.persist.onFinishHydration(() => setHydrated(true));
    if (useStore.persist.hasHydrated()) setHydrated(true);
    return unsub;
  }, []);
  // Workspace clock: a workspace left for more than 20 hours starts a fresh day;
  // evidence reminders go out while the app is open.
  useEffect(() => {
    if (!hydrated) return;
    const st = useStore.getState();
    if (Date.now() - st.clock.startedAt > 20 * 3_600_000) st.reset();
    st.tick();
    const t = setInterval(() => useStore.getState().tick(), 30_000);
    return () => clearInterval(t);
  }, [hydrated]);
  const primary = useStore((s) => s.settings.primary);
  const accent = useStore((s) => s.settings.accent);
  const tour = useStore((s) => s.settings.tourEnabled);

  useEffect(() => {
    document.documentElement.style.setProperty("--brand", primary);
    document.documentElement.style.setProperty("--accent", accent);
  }, [primary, accent]);

  return (
    <>
      {hydrated ? children : <Splash />}
      {hydrated && tour && <GuidedTour />}
      <Toaster />
    </>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-3">
        <LogoMark size={44} />
        <div className="h-1 w-28 overflow-hidden rounded-full bg-line-2">
          <div className="skeleton h-full w-full" />
        </div>
      </div>
    </div>
  );
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="hm-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f4377" />
          <stop offset="1" stopColor="#0c1a30" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#hm-g)" />
      <path d="M32 13 48 19v12c0 10.5-6.8 17.6-16 21-9.2-3.4-16-10.5-16-21V19z" fill="none" stroke="#e9eef6" strokeWidth="3.6" strokeLinejoin="round" />
      <path d="m24.5 32.5 5.2 5.2 10-11" fill="none" stroke="#34c492" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ compact, dark, sub }: { compact?: boolean; dark?: boolean; sub?: string }) {
  const name = useStore((s) => s.settings.shortName);
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={32} />
      {!compact && (
        <div className="leading-tight">
          <p className={`text-[1rem] font-semibold tracking-tight ${dark ? "text-white" : "text-ink"}`}>{name}</p>
          <p className={`text-[0.64rem] font-medium tracking-wide ${dark ? "text-white/55" : "text-ink-3"}`}>{sub ?? "Claims · ClaimWise"}</p>
        </div>
      )}
    </div>
  );
}
