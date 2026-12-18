"use client";

import { useCallback, useRef, useState } from "react";
import useSWR, { type SWRConfiguration } from "swr";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A full page load on purpose: it empties the cache, so the next person never sees data of the previous one. */
export function leaveTo(path: string) {
  window.location.assign(path);
}

export async function send<T>(method: string, path: string, body?: unknown, headers?: HeadersInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline", "You seem to be offline. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const error = data?.error;
  if (response.status === 401 && !path.startsWith("auth/")) leaveTo("/login");
  throw new ApiError(
    response.status,
    error?.code ?? "unknown",
    error?.message ?? "Something went wrong. Please try again.",
  );
}

const read = <T>(path: string) => send<T>("GET", path);

/** Pass null to wait. `path` starts after /api/v1/. */
export const useApi = <T>(path: string | null, options?: SWRConfiguration<T, ApiError>) =>
  useSWR<T, ApiError>(path && `v1/${path}`, read, {
    shouldRetryOnError: (e: ApiError) => e.status === 0 || e.status >= 500,
    ...options,
  });

/** Runs one change at a time and keeps its error so the page can show it. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, clear };
}

// ------------------------------------------------------------------ what the API returns
export type Role = "viewer" | "editor" | "manager" | "admin" | "owner";
export type Page<T> = { data: T[]; pagination: { page: number; pageSize: number; totalItems: number } };
export type Me = { id: string; organizations: { id: string; name: string; role: Role; isOnboarded: boolean }[] };
export type Usage = {
  todayMicros: number;
  dailyLimitMicros: number;
  monthMicros: number;
  monthLimitMicros: number;
  planCapMicros: number;
  planName: string;
};
export type Org = {
  id: string;
  name: string;
  role: Role;
  timezone: string;
  autonomyMode: "manual" | "semi" | "autonomous";
  autoActions: string[];
  automationPaused: boolean;
  runLimitMicros: number;
  dailyLimitMicros: number;
  monthlyLimitMicros: number;
  counts: { pendingApprovals: number; activeRuns: number; overdueContent: number; upcomingContent: number };
  usage: Usage;
  isWorkerOnline: boolean;
  aiMode: "ready" | "simulated" | "not_configured";
  activeStrategy: { id: string; title: string } | null;
  authorizableActions: { name: string; description: string }[];
};
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type Run = {
  id: string;
  kind: "agent" | "daily_summary";
  trigger: "user" | "schedule";
  objective: string;
  status: RunStatus;
  reply: string | null;
  errorMessage: string | null;
  cancelRequested: boolean;
  isObjectiveMet: boolean | null;
  costMicros: number;
  createdAt: string;
  finishedAt: string | null;
};
export type Step = {
  seq: number;
  agent: string;
  kind: "plan" | "tool" | "result" | "evaluation" | "notice";
  tool: string | null;
  title: string;
  detail: { tasks?: { agent: string; objective: string }[]; issues?: string[]; result?: string; objective?: string };
  ok: boolean;
  createdAt: string;
};
export type ContentStatus = "draft" | "scheduled" | "posted" | "archived";
export type Content = {
  id: string;
  runId: string | null;
  channel: string;
  title: string;
  body: string;
  hashtags: string[];
  visualBrief: string | null;
  status: ContentStatus;
  scheduledFor: string | null;
  postedAt: string | null;
  postedUrl: string | null;
  createdAt: string;
};
export type ApprovalStatus = "pending" | "approved" | "rejected" | "executed" | "failed" | "superseded";
export type RunDetail = Run & {
  steps: Step[];
  content: Pick<Content, "id" | "channel" | "title" | "status" | "scheduledFor">[];
  strategies: { id: string; title: string; status: string }[];
  approvals: { id: string; title: string; status: ApprovalStatus }[];
};
export type StrategyBody = {
  segments?: { name: string; need: string; message: string }[];
  channels?: { channel: string; purpose: string; posts_per_week: number }[];
  pillars?: string[];
  kpis?: { name: string; target: string; how_measured: string }[];
  campaigns?: { name: string; objective: string; weeks: number }[];
  assumptions?: string[];
};
export type Strategy = {
  id: string;
  title: string;
  summary: string;
  body: StrategyBody;
  status: "proposed" | "active" | "archived";
  createdAt: string;
};
export type Approval = {
  id: string;
  runId: string | null;
  agent: string;
  tool: string;
  args: Record<string, unknown>;
  risk: "low" | "medium" | "high" | "critical";
  title: string;
  status: ApprovalStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  result: string | null;
  createdAt: string;
  preview:
    | (Pick<Content, "channel" | "title" | "body" | "hashtags" | "visualBrief"> & { summary?: never; plan?: never })
    | { title: string; summary: string; plan: StrategyBody; channel?: never }
    | null;
};
export type Memory = {
  id: string;
  kind: "fact" | "preference" | "instruction" | "learning";
  content: string;
  source: "user" | "agent";
  updatedAt: string;
};
export type DocumentRow = { id: string; title: string; characters: number; excerpt: string; createdAt: string };
export type Schedule = {
  kind: "daily_summary" | "weekly_plan" | "monthly_review";
  isEnabled: boolean;
  hour: number;
  nextRunAt: string | null;
};
export type Activity = {
  id: number;
  actorType: "user" | "agent" | "system";
  actorId: string | null;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
};

const ROLES: Role[] = ["viewer", "editor", "manager", "admin", "owner"];
export const can = (role: Role, minimum: Role) => ROLES.indexOf(role) >= ROLES.indexOf(minimum);

/** Amounts are millionths of a US dollar. Small amounts keep enough digits to be meaningful. */
export const usd = (micros: number) => `$${(micros / 1e6).toFixed(micros > 0 && micros < 100_000 ? 4 : 2)}`;

export const CHANNELS: Record<string, { name: string; limit: number }> = {
  facebook: { name: "Facebook", limit: 5000 },
  instagram: { name: "Instagram", limit: 2200 },
  tiktok: { name: "TikTok", limit: 2200 },
  linkedin: { name: "LinkedIn", limit: 3000 },
  x: { name: "X", limit: 280 },
  email: { name: "Email", limit: 20000 },
  blog: { name: "Blog", limit: 20000 },
};
export const channelName = (id: string) => CHANNELS[id]?.name ?? id;

/** The exact text to post: the API counts the same way. */
export const postText = (item: Pick<Content, "body" | "hashtags">) =>
  item.hashtags.length ? `${item.body}\n\n${item.hashtags.map((t) => `#${t}`).join(" ")}` : item.body;

const AGENTS: Record<string, string> = {
  supervisor: "Marketing lead",
  strategist: "Strategist",
  content: "Content writer",
};
export const agentName = (id: string) => AGENTS[id] ?? id;
