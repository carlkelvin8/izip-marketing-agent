import type { RunStatus, Step } from "./api";

export type Progress = { done: number; total: number | null; current: string; upcoming: string[] };

const CHECK = "Check the work";

/**
 * How far a running piece of work is, counted from what the agent really recorded: the plan, one
 * step per planned task and the final check. Tool calls inside a task do not count. Finished work has none.
 */
export function runProgress(steps: Step[], status: RunStatus): Progress | null {
  if (status !== "queued" && status !== "running") return null;
  const plan = steps.findLast((s) => s.kind === "plan");
  if (!plan) return { done: 0, total: null, current: "Planning the work", upcoming: [] };

  const tasks = (plan.detail.tasks ?? []).map((t) => t.objective);
  const results = steps.filter((s) => s.kind === "result");
  const checks = steps.filter((s) => s.kind === "evaluation");
  const lastResult = results.at(-1)?.seq ?? 0;
  const lastCheck = checks.at(-1)?.seq ?? 0;
  // A check is still to come when there are tasks and none was checked since the last one finished.
  const checkDue = tasks.length > 0 && (checks.length === 0 || lastCheck < lastResult);

  const queue = [...tasks.slice(results.length), ...(checkDue ? [CHECK] : [])];
  const done = 1 + results.length + checks.length;
  return { done, total: done + queue.length, current: queue[0] ?? "Finishing up", upcoming: queue.slice(1) };
}
