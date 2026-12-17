"use client";

import {
  BookOpen,
  CalendarDays,
  CircleCheckBig,
  ClipboardList,
  Compass,
  History,
  LayoutGrid,
  LogOut,
  Menu,
  Pause,
  Play,
  Settings,
  SunMoon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useState } from "react";
import { can, leaveTo, type Me, type Org, send, useAction, useApi } from "@/lib/api";
import { Button, Dialog, Loaded, Notice } from "./ui";

const OrgContext = createContext<{ org: Org; refresh: () => void } | null>(null);

export function useOrg() {
  const value = use(OrgContext);
  if (!value) throw new Error("useOrg is only available inside an organization");
  return value;
}

const NAV = [
  ["", "Command center", LayoutGrid],
  ["/work", "Work", ClipboardList],
  ["/approvals", "Approvals", CircleCheckBig],
  ["/content", "Content", CalendarDays],
  ["/strategy", "Strategy", Compass],
  ["/memory", "Business memory", BookOpen],
  ["/activity", "Activity", History],
  ["/settings", "Settings", Settings],
] as const;

export const Mark = () => (
  <svg viewBox="0 0 24 24" aria-hidden className="size-6 shrink-0">
    {[0, 1, 2].flatMap((y) =>
      [0, 1, 2].map((x) => (
        <rect
          key={`${x}${y}`}
          x={x * 8.5}
          y={y * 8.5}
          width="7"
          height="7"
          className={x + y === 2 ? "fill-lit" : "fill-lagoon"}
        />
      )),
    )}
  </svg>
);

export function ThemeButton() {
  const change = () => {
    const root = document.documentElement;
    const dark =
      root.dataset.theme === "dark" || (!root.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = dark ? "light" : "dark";
    document.cookie = `theme=${root.dataset.theme};path=/;max-age=31536000;samesite=lax`;
  };
  return (
    <Button look="quiet" onClick={change} className="justify-start">
      <SunMoon aria-hidden className="size-5" />
      Light or dark
    </Button>
  );
}

function SignOut() {
  const { busy, run } = useAction();
  const out = () =>
    run(async () => {
      await send("POST", "auth/logout", {});
      leaveTo("/login");
    });
  return (
    <Button look="quiet" busy={busy} onClick={out} className="justify-start">
      <LogOut aria-hidden className="size-5" />
      Sign out
    </Button>
  );
}

function Navigation({ org, onGo }: { org: Org; onGo?: () => void }) {
  const path = usePathname();
  const base = `/app/${org.id}`;
  return (
    <nav aria-label="Main" className="grid gap-0.5">
      {NAV.map(([to, label, Icon]) => {
        const href = base + to;
        const here = to ? path.startsWith(href) : path === base;
        const waiting = to === "/approvals" ? org.counts.pendingApprovals : 0;
        return (
          <Link
            key={to}
            href={href}
            onClick={onGo}
            aria-current={here ? "page" : undefined}
            className="flex min-h-11 items-center gap-3 rounded-sm px-3 font-medium text-soft hover:bg-wash hover:text-ink aria-[current=page]:bg-wash aria-[current=page]:font-semibold aria-[current=page]:text-ink"
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            {label}
            {waiting > 0 ? (
              <span className="ml-auto min-w-6 rounded-xs bg-lit px-1.5 text-center text-sm font-bold text-on-lit">
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

function OrgPicker({ org }: { org: Org }) {
  const router = useRouter();
  const { data } = useApi<Me>("me");
  const choices = data?.organizations ?? [];
  if (choices.length < 2) return <p className="px-3 font-semibold break-words">{org.name}</p>;
  return (
    <select
      aria-label="Organization"
      className="field font-semibold"
      value={org.id}
      onChange={(e) => router.push(`/app/${e.target.value}`)}
    >
      {choices.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function StopButton({ org, refresh }: { org: Org; refresh: () => void }) {
  const { busy, error, run } = useAction();
  if (!can(org.role, "manager")) return null;
  const paused = org.automationPaused;
  const toggle = () =>
    run(async () => {
      await send("PUT", `v1/orgs/${org.id}/pause`, { isPaused: !paused });
      refresh();
    });
  return (
    <div className="grid gap-1">
      <Button look={paused ? "primary" : "danger"} busy={busy} onClick={toggle}>
        {paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
        {paused ? "Resume the agent" : "Stop the agent"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Alerts({ org }: { org: Org }) {
  return (
    <>
      {org.aiMode === "simulated" ? (
        <Notice tone="warn">
          Simulated AI. The steps run for real, but every text is canned and marked as simulated. Connect an AI provider
          for real work.
        </Notice>
      ) : null}
      {org.aiMode === "not_configured" ? (
        <Notice tone="warn">No AI provider is connected, so the agent cannot start new work.</Notice>
      ) : null}
      {org.automationPaused ? (
        <Notice tone="warn">The agent is stopped. Nothing runs until a manager resumes it.</Notice>
      ) : null}
      {!org.isWorkerOnline ? (
        <Notice tone="warn">The background service is offline. New requests wait and start when it is back.</Notice>
      ) : null}
    </>
  );
}

export function Shell({ orgId, children }: { orgId: string; children: React.ReactNode }) {
  const { data: org, error, mutate } = useApi<Org>(`orgs/${orgId}`, { refreshInterval: 10_000 });
  const [menu, setMenu] = useState(false);
  if (!org)
    return (
      <main className="mx-auto grid max-w-3xl gap-4 p-6">
        <Loaded data={undefined} error={error} retry={() => void mutate()} rows={5}>
          {() => null}
        </Loaded>
        {error?.status === 404 ? (
          <Link href="/app" className="font-semibold text-lagoon underline">
            Go to your organizations
          </Link>
        ) : null}
      </main>
    );
  const refresh = () => void mutate();
  const rest = (
    <>
      <StopButton org={org} refresh={refresh} />
      <div className="grid">
        <ThemeButton />
        <SignOut />
      </div>
    </>
  );
  return (
    <OrgContext value={{ org, refresh }}>
      <a
        href="#main"
        className="sr-only z-20 rounded-sm bg-lagoon p-3 text-on-lagoon focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh content-between gap-6 overflow-y-auto border-r border-lattice p-4 lg:grid">
          <div className="grid content-start gap-6">
            <p className="flex items-center gap-2.5 px-3 text-lg font-bold">
              <Mark /> Izip
            </p>
            <OrgPicker org={org} />
            <Navigation org={org} />
          </div>
          <div className="grid gap-2">{rest}</div>
        </aside>

        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-lattice bg-pearl px-4 py-2 lg:hidden">
          <p className="flex min-w-0 items-center gap-2.5 font-bold">
            <Mark /> <span className="truncate">{org.name}</span>
          </p>
          <Button onClick={() => setMenu(true)} aria-haspopup="dialog">
            <Menu aria-hidden className="size-5" />
            Menu
            {org.counts.pendingApprovals > 0 ? (
              <span className="rounded-xs bg-lit px-1.5 text-sm text-on-lit">
                {org.counts.pendingApprovals}
                <span className="sr-only"> approvals waiting</span>
              </span>
            ) : null}
          </Button>
        </header>
        {menu ? (
          <Dialog title="Menu" onClose={() => setMenu(false)}>
            <OrgPicker org={org} />
            <Navigation org={org} onGo={() => setMenu(false)} />
            {rest}
          </Dialog>
        ) : null}

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto grid w-full max-w-6xl content-start gap-6 p-4 outline-none sm:p-8"
        >
          <Alerts org={org} />
          {children}
        </main>
      </div>
    </OrgContext>
  );
}
