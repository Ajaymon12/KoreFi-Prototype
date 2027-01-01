"use client";
// The frame My restaurant and Settings share: a section menu beside the open section (after Klaviyo, Plain and Unify
// on Mobbin), and the rows both are made of. Everything reads as rows; a row's pencil turns it into its form.
import { useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pencil, Trash2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { TextArea } from "@/components/mvp3/controls";
import { card } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { noteMax, NOTES, type Knowledge, type NoteKey } from "@/lib/moncafe/knowledge";
import { cn } from "@/lib/utils";

export type PageSection = { id: string; label: string; about: string; Icon: LucideIcon; content: React.ReactNode; /** The section's main button, beside its title. */ action?: React.ReactNode; /** A table needs more room than rows do. */ wide?: boolean };

/** `keepMounted`: sections stay mounted, so moving between them keeps unsaved text. Otherwise only the open one loads. */
export function SectionPage({ title, path, groups, keepMounted, children }: { title: string; path: string; groups: { label?: string; sections: PageSection[] }[]; keepMounted?: boolean; children?: React.ReactNode }) {
  const asked = useSearchParams().get("section");
  const sections = groups.flatMap((g) => g.sections);
  const open = sections.find((s) => s.id === asked) ?? sections[0];
  return (
    <>
      <PageHeader title={title} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Beside the section on a wide window, a row above it otherwise */}
        <nav aria-label={title} className="flex shrink-0 gap-1 overflow-x-auto border-b border-(--color-border-default) px-3 py-2 lg:w-56 lg:flex-col lg:gap-5 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:py-4">
          {groups.map((g, i) => (
            <div key={g.label ?? i} role="group" aria-label={g.label ?? title} className="flex gap-1 lg:flex-col">
              {g.label && (
                <p aria-hidden className="truncate px-2.5 pb-1 text-label-sm text-(--color-text-secondary) max-lg:hidden">
                  {g.label}
                </p>
              )}
              {g.sections.map(({ id, label, Icon }) => (
                <Link
                  key={id}
                  href={`${path}?section=${id}`}
                  replace
                  scroll={false}
                  aria-current={id === open.id ? "page" : undefined}
                  className={cn(
                    "flex h-8 shrink-0 items-center gap-2 rounded-medium px-2.5 text-menu-md outline-none transition-colors focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)",
                    id === open.id ? "bg-(--color-neutral-light) font-medium text-(--color-text-primary)" : "text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) hover:text-(--color-text-primary)",
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className={cn("mx-auto w-full px-4 pt-6 pb-14 sm:px-8 lg:pt-10", open.wide ? "max-w-[1120px]" : "max-w-[768px]")}>
            {sections
              .filter((s) => keepMounted || s.id === open.id)
              .map((s) => (
                <section key={s.id} aria-labelledby={`section-${s.id}`} hidden={s.id !== open.id}>
                  <div className="mb-6 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 id={`section-${s.id}`} className="text-page-title font-medium text-(--color-text-primary)">
                        {s.label}
                      </h2>
                      <p className="mt-1 text-body-md text-(--color-text-secondary)">{s.about}</p>
                    </div>
                    {s.action}
                  </div>
                  {s.content}
                </section>
              ))}
          </div>
        </div>
      </div>
      {children}
    </>
  );
}

// ───────────────────────── Rows ─────────────────────────

export const rows = cn(card, "divide-y divide-(--color-border-default)");
export const heading = "mb-3 text-subtitle-md font-medium text-(--color-text-primary)";
export const link = "text-(--color-text-clickable) underline-offset-2 hover:underline";

/** A setting: what it is on the left, its value or control on the right. */
export function SettingRow({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-body-md font-medium text-(--color-text-primary)">{label}</p>
        {hint && <p className="text-body-sm text-(--color-text-secondary)">{hint}</p>}
      </div>
      <div className="flex min-w-0 items-center gap-3 text-body-md text-(--color-text-primary)">{children}</div>
    </li>
  );
}

/** A label beside what's saved for it. */
export const Detail = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid gap-x-6 gap-y-1 sm:grid-cols-[128px_1fr]">
    <p className="text-body-md font-medium text-(--color-text-primary)">{label}</p>
    <p className="text-body-md break-words whitespace-pre-line text-(--color-text-secondary)">{children}</p>
  </div>
);

/** One row: what's saved, with a pencil that swaps it for its form. */
export function EditRow<T>({ name, value, save, onRemove, fields, children }: { name: string; value: T; save: (next: T) => Promise<void>; onRemove?: () => void; fields: (draft: T, set: (next: T) => void) => React.ReactNode; children: React.ReactNode }) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const close = () => {
    setDraft(null);
    setError(null);
    // Back to the pencil, so the keyboard keeps its place.
    requestAnimationFrame(() => row.current?.querySelector("button")?.focus({ preventScroll: true }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      await save(draft.value);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!draft)
    return (
      <li ref={row} className="flex items-start gap-3 py-3.5 pr-3 pl-4">
        <div className="min-w-0 flex-1">{children}</div>
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${name}`} onClick={() => setDraft({ value })}><Pencil aria-hidden className="size-3.5 text-(--color-text-secondary)" /></Button>
        {onRemove && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={onRemove}><Trash2 aria-hidden className="size-3.5 text-(--color-text-secondary)" /></Button>}
      </li>
    );
  return (
    <li ref={row} className="p-4">
      <form aria-label={`Edit ${name}`} onSubmit={submit}>
        {typeof value !== "string" && <p className="mb-3 text-body-md font-medium text-(--color-text-primary)">{name}</p>}
        {fields(draft.value, (next) => setDraft({ value: next }))}
        {error && (
          <p role="alert" className="mt-3 text-body-md text-(--color-text-danger)">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={close}>Cancel</Button>
          <Button size="sm" loading={busy} type="submit">Save</Button>
        </div>
      </form>
    </li>
  );
}

/** An empty row's form, for something new. */
export function NewRow({ label, field, save, onClose }: { label: string; field: (draft: string, set: (v: string) => void) => React.ReactNode; save: (text: string) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await save(draft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <li className="p-4">
      <form aria-label={label} onSubmit={submit}>
        {field(draft, setDraft)}
        {error && (
          <p role="alert" className="mt-3 text-body-md text-(--color-text-danger)">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button size="sm" loading={busy} type="submit">Save</Button>
        </div>
      </form>
    </li>
  );
}

/** Parts of the knowledge base kept as text, a row each. */
export function Notes({ keys, data, save, readOnly }: { keys: NoteKey[]; data: Knowledge; save: (patch: Partial<Knowledge>) => Promise<void>; readOnly?: boolean }) {
  return (
    <ul className={rows}>
      {keys.map((k) => {
        const saved = <Detail label={NOTES[k]}>{data[k].trim() || "Not added yet"}</Detail>;
        return readOnly ? (
          <li key={k} className="px-4 py-3.5">{saved}</li>
        ) : (
          <EditRow<string>
            key={k}
            name={NOTES[k]}
            value={data[k]}
            save={(next) => save({ [k]: next })}
            fields={(d, set) => <TextArea label={NOTES[k]} rows={5} autoFocus maxLength={noteMax(k)} value={d} onChange={set} />}
          >
            {saved}
          </EditRow>
        );
      })}
    </ul>
  );
}
