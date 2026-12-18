import { expect, test } from "vitest";
import type { Step } from "@/lib/api";
import { runProgress } from "@/lib/progress";

const step = (seq: number, kind: Step["kind"], detail: Step["detail"] = {}): Step => ({
  seq,
  agent: "content_writer",
  kind,
  tool: null,
  title: `step ${seq}`,
  detail,
  ok: true,
  createdAt: "2026-12-18T02:35:00Z",
});
const plan = step(1, "plan", {
  tasks: [
    { agent: "content_writer", objective: "Draft the Facebook post" },
    { agent: "content_writer", objective: "Draft the LinkedIn post" },
  ],
});

test("before the plan there is no count, only planning", () => {
  expect(runProgress([], "running")).toEqual({ done: 0, total: null, upcoming: [], current: "Planning the work" });
});

test("the plan, each planned task and the final check make up the steps", () => {
  expect(runProgress([plan], "running")).toEqual({
    done: 1,
    total: 4,
    current: "Draft the Facebook post",
    upcoming: ["Draft the LinkedIn post", "Check the work"],
  });
});

test("tool calls do not count; a finished task does", () => {
  const p = runProgress([plan, step(2, "tool"), step(3, "result"), step(4, "tool")], "running");
  expect(p).toMatchObject({ done: 2, total: 4, current: "Draft the LinkedIn post", upcoming: ["Check the work"] });
});

test("after every task the check is current", () => {
  const p = runProgress([plan, step(2, "result"), step(3, "result")], "running");
  expect(p).toMatchObject({ done: 3, total: 4, current: "Check the work", upcoming: [] });
});

test("extra fix-up tasks grow the total instead of passing it", () => {
  const steps = [plan, step(2, "result"), step(3, "result"), step(4, "evaluation"), step(5, "result")];
  const p = runProgress(steps, "running");
  expect(p?.done).toBeLessThanOrEqual(p?.total ?? 0);
  expect(p?.current).toBe("Check the work");
});

test("a plan without tasks ends with the plan", () => {
  expect(runProgress([step(1, "plan", { tasks: [] })], "running")).toMatchObject({ done: 1, total: 1 });
});

test("finished work shows no progress", () => {
  expect(runProgress([plan, step(2, "result")], "succeeded")).toBeNull();
});
