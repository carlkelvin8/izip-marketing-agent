"use client";

import { CalendarClock, Copy, Send, SquarePen } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { can, channelName, CHANNELS, type Content, postText, send, useAction } from "@/lib/api";
import { showDateTime, toInstant, toLocalInput } from "@/lib/time";
import { showToast } from "@/lib/toasts";
import { PostPreview } from "./post-preview";
import { useOrg } from "./shell";
import { Button, Dialog, ErrorNote, Field, Status } from "./ui";

/** A ring that fills toward the channel's limit. The hint under the text says the same in words. */
function LimitRing({ length, limit }: { length: number; limit: number }) {
  const share = Math.min(length / limit, 1) * 100;
  const over = length > limit;
  return (
    <svg viewBox="0 0 36 36" aria-hidden className="size-8 shrink-0">
      <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-wash" />
      <circle
        cx="18"
        cy="18"
        r="15"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${share} 100`}
        transform="rotate(-90 18 18)"
        className={`transition-[stroke-dasharray] duration-300 ${over ? "stroke-bad" : share > 90 ? "stroke-[#c7920e]" : "stroke-lagoon"}`}
      />
    </svg>
  );
}

const DONE: Record<string, string> = {
  archived: "Archived.",
  draft: "Moved back to drafts.",
  posted: "Marked as posted.",
};

export const splitTags = (text: string) => text.split(/[\s,#]+/).filter(Boolean);

export function ContentEditor({ item, onClose, onSaved }: { item: Content; onClose: () => void; onSaved: () => void }) {
  const { org, refresh } = useOrg();
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const [tags, setTags] = useState(item.hashtags.join(" "));
  const [brief, setBrief] = useState(item.visualBrief ?? "");
  const [when, setWhen] = useState(item.scheduledFor ? toLocalInput(item.scheduledFor, org.timezone) : "");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  const manager = can(org.role, "manager");
  const open = item.status === "draft" || item.status === "scheduled";
  const editable = open && can(org.role, "editor");
  const text = postText({ body, hashtags: splitTags(tags) });
  const length = Array.from(text).length; // characters as the API counts them, so an emoji is not two
  const limit = CHANNELS[item.channel]?.limit ?? 5000;
  const changed =
    title !== item.title ||
    body !== item.body ||
    tags !== item.hashtags.join(" ") ||
    brief !== (item.visualBrief ?? "");
  const edits = changed ? { title, body, hashtags: splitTags(tags), visualBrief: brief || null } : {};

  const save = async (change: { status?: string; postedUrl?: string }) => {
    const done = await run(() => send("PATCH", `v1/orgs/${org.id}/content/${item.id}`, { ...edits, ...change }));
    if (done) {
      showToast((change.status && DONE[change.status]) || "Changes saved.");
      onSaved();
      refresh();
      onClose();
    }
  };
  const schedule = () =>
    run(async () => {
      const scheduledFor = toInstant(when, org.timezone);
      await send("PATCH", `v1/orgs/${org.id}/content/${item.id}`, { ...edits, status: "scheduled", scheduledFor });
      showToast(`Scheduled for ${showDateTime(scheduledFor, org.timezone)}.`, {
        href: `/app/${org.id}/content?view=calendar`,
        linkText: "See the calendar",
      });
      onSaved();
      refresh();
      onClose();
    });
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(text).catch(() => {
        throw new Error("The browser blocked copying. Select the text and copy it by hand.");
      });
      setCopied(true);
      showToast("Post text copied.");
    });

  return (
    <Dialog title={`${channelName(item.channel)} content`} size="large" icon={SquarePen} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Status value={item.status} />
        {item.status === "scheduled" && item.scheduledFor ? (
          <span className="text-sm">{showDateTime(item.scheduledFor, org.timezone)}</span>
        ) : null}
        {item.runId ? (
          <Link href={`/app/${org.id}/work/${item.runId}`} className="text-sm text-lagoon underline">
            See the work that made this
          </Link>
        ) : null}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-5">
          <Field label="Name" hint="Only your team sees this.">
            {(p) => (
              <input
                {...p}
                className="field"
                maxLength={200}
                disabled={!editable}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Text"
            hint={`${length.toLocaleString()} of ${limit.toLocaleString()} characters, hashtags included`}
          >
            {(p) => (
              <textarea
                {...p}
                className="field min-h-48"
                aria-invalid={length > limit}
                disabled={!editable}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
          <Field label="Hashtags" hint="Separate them with spaces.">
            {(p) => (
              <input
                {...p}
                className="field"
                disabled={!editable}
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            )}
          </Field>
          <Field label="Picture or video brief">
            {(p) => (
              <textarea
                {...p}
                className="field"
                maxLength={4000}
                disabled={!editable}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-3 rounded-sm border border-[#e4e8f3] bg-pearl p-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-3">
            <h3>Preview</h3>
            <LimitRing length={length} limit={limit} />
          </div>
          <PostPreview
            orgName={org.name}
            channel={item.channel}
            text={text}
            visualBrief={brief || null}
            when={when ? showDateTime(toInstant(when, org.timezone), org.timezone) : "Not planned yet"}
          />
          <p className="text-sm text-soft">A likeness to check the wording. It updates as you type.</p>
        </div>
      </div>
      {item.postedUrl ? (
        <a href={item.postedUrl} target="_blank" rel="noopener noreferrer" className="text-lagoon underline">
          Open the post
        </a>
      ) : null}
      <ErrorNote message={error} />
      <div className="flex flex-wrap gap-2">
        {editable ? (
          <Button look="primary" busy={busy} disabled={!changed || length > limit} onClick={() => save({})}>
            Save changes
          </Button>
        ) : null}
        <Button onClick={copy}>
          <Copy aria-hidden className="size-4" />
          {copied ? "Copied" : "Copy text"}
        </Button>
        {open && can(org.role, "editor") ? (
          <Button busy={busy} onClick={() => save({ status: "archived" })}>
            Archive
          </Button>
        ) : null}
        {item.status === "archived" && can(org.role, "editor") ? (
          <Button busy={busy} onClick={() => save({ status: "draft" })}>
            Restore as draft
          </Button>
        ) : null}
        {item.status === "scheduled" && can(org.role, "editor") ? (
          <Button busy={busy} onClick={() => save({ status: "draft" })}>
            Take off the schedule
          </Button>
        ) : null}
      </div>
      {!manager && item.status === "scheduled" ? (
        <p className="text-sm text-soft">
          If you change the text, it goes back to draft until a manager schedules it again.
        </p>
      ) : null}

      {open && manager ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-3 rounded-sm border border-[#e4e8f3] bg-pearl p-4">
            <h3 className="flex items-center gap-2">
              <CalendarClock aria-hidden className="size-5 text-lagoon" />
              Plan it
            </h3>
            <Field label="Planned time" hint={`Time in ${org.timezone.replace("_", " ")}`}>
              {(p) => (
                <input
                  {...p}
                  type="datetime-local"
                  className="field"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              )}
            </Field>
            <Button busy={busy} disabled={!when} onClick={schedule}>
              {item.status === "scheduled" ? "Change the time" : "Schedule"}
            </Button>
          </div>
          <div className="grid content-start gap-3 rounded-sm border border-[#e4e8f3] bg-pearl p-4">
            <h3 className="flex items-center gap-2">
              <Send aria-hidden className="size-5 text-lagoon" />
              After you post it
            </h3>
            <Field
              label="Link to the post (optional)"
              hint="Izip does not post for you yet. Post it yourself, then record it here."
            >
              {(p) => (
                <input
                  {...p}
                  type="url"
                  className="field"
                  placeholder="https://"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                />
              )}
            </Field>
            <Button busy={busy} onClick={() => save({ status: "posted", ...(link ? { postedUrl: link } : {}) })}>
              Mark as posted
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
