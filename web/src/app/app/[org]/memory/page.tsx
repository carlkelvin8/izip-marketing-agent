"use client";

import { FileText, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { type Profile, ProfileForm } from "@/components/profile-form";
import { useOrg } from "@/components/shell";
import { Button, Dialog, Empty, ErrorNote, Field, IconTile, Loaded, Pager, Tabs, TINT, Title } from "@/components/ui";
import { can, type DocumentRow, type Memory, type Page, send, useAction, useApi } from "@/lib/api";
import { showDateTime } from "@/lib/time";

const KINDS: Record<Memory["kind"], string> = {
  instruction: "Rule",
  fact: "Fact",
  preference: "Preference",
  learning: "Learned",
};
const KIND_TONE: Record<Memory["kind"], keyof typeof TINT> = {
  instruction: "blue",
  fact: "green",
  preference: "violet",
  learning: "amber",
};
const ADD_FORM = "card grid gap-4 border-[#c9d6fb] p-5 shadow-[0_8px_24px_-12px_rgb(31_79_214/0.25)] sm:p-6";

function MemoryRow({ item, onChange }: { item: Memory; onChange: () => void }) {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState<string | null>(null);
  const path = `v1/orgs/${org.id}/memories/${item.id}`;
  const remove = async () => {
    if (await run(() => send("DELETE", path))) onChange();
  };
  const save = async () => {
    if (!(await run(() => send("PATCH", path, { content: draft })))) return;
    setDraft(null);
    onChange();
  };
  return (
    <li className="grid gap-2 px-5 py-4 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:gap-5">
      <span className={`h-fit w-fit rounded-full px-2.5 py-0.5 text-sm font-bold ${TINT[KIND_TONE[item.kind]]}`}>
        {KINDS[item.kind]}
      </span>
      <div className="grid gap-2">
        {draft === null ? (
          <p className="break-words whitespace-pre-wrap">{item.content}</p>
        ) : (
          <textarea
            aria-label="Memory text"
            className="field"
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        )}
        <p className="text-sm text-soft">
          {item.source === "agent" ? "Written by the agent" : "Written by your team"},{" "}
          {showDateTime(item.updatedAt, org.timezone)}
        </p>
        <ErrorNote message={error} />
      </div>
      {!can(org.role, "editor") ? null : draft === null ? (
        <div className="flex gap-1 self-start">
          <Button look="quiet" onClick={() => setDraft(item.content)}>
            Edit
          </Button>
          <Button look="quiet" busy={busy} onClick={remove}>
            Delete
          </Button>
        </div>
      ) : (
        <div className="flex gap-1 self-start">
          <Button look="primary" busy={busy} disabled={!draft.trim()} onClick={save}>
            Save
          </Button>
          <Button look="quiet" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
      )}
    </li>
  );
}

function Memories() {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const { busy, error: failed, run } = useAction();
  const { data, error, mutate } = useApi<Page<Memory>>(`orgs/${org.id}/memories?page=${page}&pageSize=25`);
  const add = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      await send("POST", `v1/orgs/${org.id}/memories`, Object.fromEntries(new FormData(form)));
      form.reset();
      await mutate();
    });
  };
  return (
    <>
      {can(org.role, "editor") ? (
        <form onSubmit={add} className={`${ADD_FORM} sm:grid-cols-[14rem_minmax(0,1fr)_auto] sm:items-end`}>
          <Field label="Kind">
            {(p) => (
              <select {...p} name="kind" className="field">
                <option value="instruction">Rule to always follow</option>
                <option value="fact">Fact</option>
                <option value="preference">Preference</option>
              </select>
            )}
          </Field>
          <Field label="What to remember">
            {(p) => (
              <input
                {...p}
                name="content"
                required
                maxLength={2000}
                className="field"
                placeholder="For example: we are closed on Mondays"
              />
            )}
          </Field>
          <Button type="submit" look="primary" busy={busy}>
            Remember
          </Button>
          <div className="empty:hidden sm:col-span-3">
            <ErrorNote message={failed} />
          </div>
        </form>
      ) : null}
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title="Nothing remembered yet">
              Add what a new marketing hire would need to know. The agent adds what it learns.
            </Empty>
          ) : (
            false
          )
        }
      >
        {(list) => (
          <>
            <ul className="card divide-y divide-[#edf0f7]">
              {list.data.map((m) => (
                <MemoryRow key={m.id} item={m} onChange={() => void mutate()} />
              ))}
            </ul>
            <Pager page={page} size={25} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

function AddDocument({ onAdded }: { onAdded: () => void }) {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const pick = (file: File) =>
    run(async () => {
      if (file.size > 800_000) throw new Error("That file is too large. Use text files up to 800 KB.");
      const text = await file.text();
      // Both characters mean the file is not readable text.
      if (text.includes("\u0000") || text.includes("�"))
        throw new Error("That is not a plain text file. Use .txt, .md or .csv.");
      setContent(text);
      setTitle((t) => t || file.name.replace(/\.\w+$/, ""));
    });
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!(await run(() => send("POST", `v1/orgs/${org.id}/documents`, { title, content })))) return;
    setTitle("");
    setContent("");
    onAdded();
  };
  return (
    <form onSubmit={add} className={`${ADD_FORM} max-w-3xl`}>
      <h2>Add a document</h2>
      <Field label="Text file (optional)" hint="Plain text, Markdown or CSV. Or paste the text below.">
        {(p) => (
          <input
            {...p}
            type="file"
            accept=".txt,.md,.csv,text/plain"
            className="field"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void pick(file);
            }}
          />
        )}
      </Field>
      <Field label="Title">
        {(p) => (
          <input
            {...p}
            required
            maxLength={200}
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
      </Field>
      <Field label="Text" hint={`${content.length.toLocaleString()} of 200,000 characters`}>
        {(p) => (
          <textarea
            {...p}
            required
            className="field min-h-32"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        )}
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" look="primary" busy={busy} className="justify-self-start">
        Add document
      </Button>
    </form>
  );
}

function DeleteDocument({ item, onClose, onDone }: { item: DocumentRow; onClose: () => void; onDone: () => void }) {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const remove = async () => {
    if (!(await run(() => send("DELETE", `v1/orgs/${org.id}/documents/${item.id}`)))) return;
    onDone();
    onClose();
  };
  return (
    <Dialog
      title="Delete this document?"
      size="small"
      icon={Trash2}
      tone="red"
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button look="danger" busy={busy} onClick={remove}>
            Delete document
          </Button>
        </>
      }
    >
      <p className="text-soft">“{item.title}” will be gone for good, and the agent can no longer use it.</p>
      <ErrorNote message={error} />
    </Dialog>
  );
}

function Documents() {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const [doomed, setDoomed] = useState<DocumentRow | null>(null);
  const { data, error, mutate } = useApi<Page<DocumentRow>>(`orgs/${org.id}/documents?page=${page}&pageSize=25`);
  const editor = can(org.role, "editor");
  return (
    <>
      {editor ? <AddDocument onAdded={() => void mutate()} /> : null}
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title="No documents yet">
              Add a menu, a price list or a brand guide. The agent looks things up in them.
            </Empty>
          ) : (
            false
          )
        }
      >
        {(list) => (
          <>
            <ul className="card divide-y divide-[#edf0f7]">
              {list.data.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4">
                  <IconTile icon={FileText} tone="violet" />
                  <div className="min-w-0 flex-1 basis-72">
                    <h3 className="break-words">{d.title}</h3>
                    <p className="line-clamp-2 break-words text-soft">{d.excerpt}</p>
                    <p className="text-sm text-soft">{d.characters.toLocaleString()} characters</p>
                  </div>
                  {editor ? (
                    <Button look="quiet" onClick={() => setDoomed(d)}>
                      Delete
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            <Pager page={page} size={25} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
      {doomed ? <DeleteDocument item={doomed} onClose={() => setDoomed(null)} onDone={() => void mutate()} /> : null}
    </>
  );
}

function BusinessProfile() {
  const { org } = useOrg();
  const { data, error, mutate } = useApi<Profile>(`orgs/${org.id}/profile`, { revalidateOnFocus: false });
  return (
    <Loaded data={data} error={error} retry={() => void mutate()} rows={6}>
      {(profile) => (
        <div className="card max-w-4xl p-5 sm:p-6">
          <ProfileForm
            orgId={org.id}
            profile={profile}
            readOnly={!can(org.role, "manager")}
            onSaved={() => void mutate()}
          />
        </div>
      )}
    </Loaded>
  );
}

export default function MemoryPage() {
  const { org } = useOrg();
  const view = useSearchParams().get("view");
  const current = view === "documents" || view === "profile" ? view : "notes";
  const base = `/app/${org.id}/memory`;
  return (
    <>
      <Title text="What the agent knows about your business when it writes.">Business memory</Title>
      <Tabs
        look="pills"
        label="Show"
        current={current}
        items={[
          { id: "notes", label: "Rules and facts", href: base },
          { id: "documents", label: "Documents", href: `${base}?view=documents` },
          { id: "profile", label: "Business profile", href: `${base}?view=profile` },
        ]}
      />
      {current === "notes" ? <Memories /> : current === "documents" ? <Documents /> : <BusinessProfile />}
    </>
  );
}
