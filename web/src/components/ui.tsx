"use client";

import {
  Archive,
  Ban,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Inbox,
  Info,
  Loader,
  type LucideIcon,
  Pencil,
  Send,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";

const BUTTON = {
  primary:
    "bg-lagoon bg-linear-to-b from-[#2d5ce6] to-lagoon text-on-lagoon shadow-[0_6px_16px_rgb(31_79_214/0.25)] hover:brightness-110 [&:disabled:not([aria-busy])]:bg-[#dde3f3] [&:disabled:not([aria-busy])]:bg-none [&:disabled:not([aria-busy])]:text-[#5b6685] [&:disabled:not([aria-busy])]:opacity-100 [&:disabled:not([aria-busy])]:shadow-none [&:disabled:not([aria-busy])]:hover:brightness-100",
  plain: "border border-edge bg-pane text-ink hover:bg-wash",
  danger: "border border-bad bg-pane text-bad hover:bg-wash",
  quiet: "text-lagoon hover:bg-wash",
};
const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-sm px-4 py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55";
type Look = keyof typeof BUTTON;

export function Button({
  look = "plain",
  busy = false,
  className = "",
  children,
  ...rest
}: React.ComponentProps<"button"> & { look?: Look; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
      className={`${BUTTON_BASE} ${BUTTON[look]} ${className}`}
    >
      {busy ? <Loader aria-hidden className="size-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  look = "plain",
  className = "",
  ...rest
}: React.ComponentProps<typeof Link> & { look?: Look }) {
  return <Link {...rest} className={`${BUTTON_BASE} ${BUTTON[look]} ${className}`} />;
}

/** A labelled input. The child receives the id and the description it should point at. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (props: { id: string; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children({ id, "aria-describedby": hint ? `${id}-hint` : undefined })}
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-soft">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Notice({
  tone = "info",
  children,
  action,
  live = true,
}: {
  tone?: "info" | "warn" | "bad" | "good";
  children: React.ReactNode;
  action?: React.ReactNode;
  /** Pass false when the notice sits inside a live region that is always on the page. */
  live?: boolean;
}) {
  const Icon = { info: Info, warn: TriangleAlert, bad: CircleAlert, good: CircleCheck }[tone];
  const look = {
    info: "bg-wash text-ink",
    warn: "bg-lit text-on-lit",
    bad: "border border-bad bg-pane text-bad",
    good: "border border-good bg-pane text-good",
  }[tone];
  return (
    <div
      role={live ? (tone === "bad" ? "alert" : "status") : undefined}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-sm px-4 py-3 ${look}`}
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      <div className="min-w-0 flex-1 basis-60">{children}</div>
      {action}
    </div>
  );
}

export const ErrorNote = ({ message }: { message: string | null | undefined }) =>
  message ? <Notice tone="bad">{message}</Notice> : null;

/** What a list shows while it loads, when it fails and when it has nothing in it. */
export function Loaded<T>({
  data,
  error,
  retry,
  empty,
  rows = 3,
  children,
}: {
  data: T | undefined;
  error?: Error;
  retry?: () => void;
  empty?: React.ReactNode | false;
  rows?: number;
  children: (data: T) => React.ReactNode;
}) {
  if (data !== undefined) return empty || children(data);
  if (error)
    return (
      <Notice tone="bad" action={retry ? <Button onClick={retry}>Try again</Button> : null}>
        {error.message}
      </Notice>
    );
  return (
    <div role="status" className="grid gap-2">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="working h-16 rounded-sm bg-wash" />
      ))}
    </div>
  );
}

export function Empty({
  title,
  children,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  children: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
}) {
  return (
    <div className="card grid justify-items-center gap-2 px-6 py-10 text-center">
      <span className="mb-1 grid size-14 place-items-center rounded-sm bg-wash text-lagoon">
        <Icon aria-hidden className="size-6" />
      </span>
      <h3>{title}</h3>
      <div className="max-w-md text-soft">{children}</div>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** A small rounded square with an icon, in one of the app's soft tints. */
export function IconTile({ icon: Icon, tone = "blue" }: { icon: LucideIcon; tone?: keyof typeof TINT }) {
  return (
    <span className={`grid size-10 shrink-0 place-items-center rounded-sm ${TINT[tone]}`}>
      <Icon aria-hidden className="size-5" />
    </span>
  );
}
export const TINT = {
  blue: "bg-wash text-lagoon",
  amber: "bg-[#fff2cc] text-[#7a5800]",
  green: "bg-[#dff3e8] text-good",
  violet: "bg-[#efe7ff] text-[#5b3cc4]",
  red: "bg-[#fde4e1] text-bad",
  grey: "bg-[#eceef4] text-soft",
};

const STATUS: Record<string, [label: string, icon: LucideIcon, look: string]> = {
  queued: ["Waiting to start", Clock, TINT.grey],
  running: ["Working", Loader, TINT.blue],
  succeeded: ["Done", CircleCheck, TINT.green],
  failed: ["Failed", CircleAlert, TINT.red],
  cancelled: ["Stopped", Ban, TINT.grey],
  pending: ["Needs a decision", TriangleAlert, "bg-lit text-on-lit"],
  approved: ["Approved, starting", Check, TINT.blue],
  executed: ["Approved and done", CircleCheck, TINT.green],
  rejected: ["Rejected", X, TINT.grey],
  superseded: ["No longer valid", Ban, TINT.grey],
  draft: ["Draft", Pencil, TINT.grey],
  scheduled: ["Scheduled", Clock, "bg-lit text-on-lit"],
  posted: ["Posted", Send, TINT.green],
  archived: ["Archived", Archive, TINT.grey],
  proposed: ["Proposed", Pencil, TINT.grey],
  active: ["Active", CircleCheck, TINT.green],
};

export function Status({ value, label }: { value: string; label?: string }) {
  const [text, Icon, look] = STATUS[value] ?? [value, Info, "text-soft"];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap ${look}`}
    >
      <Icon aria-hidden className={`size-4 shrink-0 ${value === "running" ? "animate-spin" : ""}`} />
      {label ?? text}
    </span>
  );
}

/** Native dialog: the browser keeps focus inside, closes on Escape and returns focus afterwards. */
export function Dialog({
  title,
  onClose,
  size = "wide",
  icon,
  tone = "blue",
  actions,
  children,
}: {
  title: string;
  onClose: () => void;
  /** "small" suits a short question such as a confirmation; "large" an editor with a preview beside it. */
  size?: "wide" | "small" | "large";
  /** Shown beside the title; suits a confirmation. */
  icon?: LucideIcon;
  tone?: keyof typeof TINT;
  /** Buttons for the footer, in reading order; the main action goes last. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[92dvh] ${{ small: "w-[min(28rem,calc(100vw-1.5rem))]", wide: "w-[min(44rem,calc(100vw-1.5rem))]", large: "w-[min(68rem,calc(100vw-1.5rem))]" }[size]} overflow-y-auto rounded-[1.125rem] border border-[#dfe4f1] bg-pane p-0 text-ink shadow-[0_24px_64px_-16px_rgb(11_16_41/0.4)]`}
    >
      <div
        className={`sticky top-0 z-10 flex items-center justify-between gap-3 bg-pane py-3 pr-3 pl-5 ${icon ? "" : "border-b border-[#edf0f7]"}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {icon ? <IconTile icon={icon} tone={tone} /> : null}
          <h2 id={id}>{title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-11 shrink-0 place-items-center rounded-full text-soft hover:bg-pearl hover:text-ink"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className={`grid gap-4 px-5 ${icon ? "pt-1 pb-5" : "py-5"}`}>{children}</div>
      {actions ? (
        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[#edf0f7] bg-pearl px-5 py-3.5">
          {actions}
        </div>
      ) : null}
    </dialog>
  );
}

export function Pager({
  page,
  total,
  size,
  onPage,
}: {
  page: number;
  total: number;
  size: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.ceil(total / size);
  if (pages < 2) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-3">
      <Button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Newer
      </Button>
      <span className="text-sm text-soft">
        Page {page} of {pages}
      </span>
      <Button disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Older
      </Button>
    </nav>
  );
}

/** Links that switch between views of one page and keep the choice in the address. */
export function Tabs({
  current,
  items,
  look = "line",
  label = "Views",
}: {
  current: string;
  items: { id: string; label: string; href: string }[];
  /** "pills" is a compact switch for filtering one list. */
  look?: "line" | "pills";
  label?: string;
}) {
  if (look === "pills")
    return (
      <nav aria-label={label} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-sm bg-[#e4e8f3] p-1">
        {items.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === current ? "page" : undefined}
            className="flex min-h-10 items-center rounded-[0.6rem] px-4 text-sm font-bold whitespace-nowrap text-soft hover:text-ink aria-[current=page]:bg-pane aria-[current=page]:text-lagoon aria-[current=page]:shadow-sm"
          >
            {t.label}
          </Link>
        ))}
      </nav>
    );
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto border-b border-lattice">
      {items.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? "page" : undefined}
          className="-mb-px flex min-h-11 items-center border-b-3 border-transparent px-3 font-semibold whitespace-nowrap text-soft hover:text-ink aria-[current=page]:border-lagoon aria-[current=page]:text-ink"
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function Title({
  children,
  text,
  action,
}: {
  children: React.ReactNode;
  text?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="grid gap-1">
        <h1>{children}</h1>
        {text ? <p className="max-w-prose text-soft">{text}</p> : null}
      </div>
      {action}
    </header>
  );
}
