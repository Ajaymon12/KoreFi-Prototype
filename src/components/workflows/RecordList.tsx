"use client";
// A customer's list of records with its side panel, in the look of Mon' Cafe's Menu page (moncafe/MenuSection): tabs with
// counts, a search across every tab, the table, and one record beside it to read or edit.
import { useCallback, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown, Download, Pencil, Plus, Search } from "lucide-react";
import { Ask } from "@/components/moncafe/MenuSection";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { CountTabs } from "@/components/ui/CountTabs";
import { DetailDrawer, roundBtn } from "@/components/ui/DetailDrawer";
import { cn } from "@/lib/utils";

const ALL = "all";
const FORM = "record-form";
type Open = { key: string; editing: boolean } | { adding: true } | null;
/** Which record is open. Leaving unsaved edits asks first: `leaving` is where to go once they say so. */
export function useRecords() {
  const [open, setOpen] = useState<Open>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ to: Open } | null>(null);
  const go = useCallback((to: Open) => (dirty ? setLeaving({ to }) : setOpen(to)), [dirty]);
  const leave = useCallback((to: Open) => (setDirty(false), setLeaving(null), setOpen(to)), []);
  return { open, go, leave, leaving, stay: () => setLeaving(null), setDirty };
}
type Records = ReturnType<typeof useRecords>;

export const AddButton = ({ records, noun }: { records: Records; noun: string }) => (
  <Button className="shrink-0" onClick={() => records.go({ adding: true })}>
    <Plus aria-hidden />
    Add {noun}
  </Button>
);

/** `wide`: only while no panel is beside the table. */
export type Column<T> = { header: string; cell: (r: T) => React.ReactNode; className?: string; wide?: boolean };
export type FormProps = { id: string; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void; /** With the key of what was saved, and its tab. */ onSaved: (key?: string, tab?: string) => void; tab?: string };
type Props<T> = {
  records: Records;
  rows: T[];
  keyOf: (r: T) => string;
  nameOf: (r: T) => string;
  underName: (r: T) => string;
  noun: string;
  /** Every tab in order, and which one a record is in. */
  tabs: { key: string; label: string }[];
  tabOf: (r: T) => string;
  tabsLabel: string;
  allFirst?: boolean;
  searchLabel: string;
  searchIn: (r: T) => string;
  columns: Column<T>[];
  download: () => void;
  canEdit: boolean;
  /** False while another section shows: the panel hides, and unsaved edits are still there on the way back. */
  here: boolean;
  view: (r: T) => React.ReactNode;
  form: (r: T | undefined, p: FormProps) => React.ReactNode;
};

export function RecordList<T>({ records, rows, keyOf, nameOf, underName, noun, tabs, tabOf, tabsLabel, allFirst, searchLabel, searchIn, columns, download, canEdit, here, view, form }: Props<T>) {
  const { open, go, leave, leaving, stay, setDirty } = records;
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dir, setDir] = useState<"asc" | "desc" | null>(null);
  const [busy, setBusy] = useState(false);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // A search looks through every tab, so it shows under All; clearing it goes back to the tab they were on.
  const tab = words.length ? ALL : picked && (picked === ALL || tabs.some((t) => t.key === picked)) ? picked : allFirst ? ALL : (tabs[0]?.key ?? ALL);
  const inTab = rows.filter((r) => (words.length ? words.every((w) => searchIn(r).toLowerCase().includes(w)) : tab === ALL || tabOf(r) === tab));
  const shown = dir ? [...inTab].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "en-US", { numeric: true }) * (dir === "asc" ? 1 : -1)) : inTab;
  const all = { key: ALL, label: "All", count: rows.length };
  const counted = tabs.map((t) => ({ ...t, count: rows.filter((r) => tabOf(r) === t.key).length }));

  const openKey = open && "key" in open ? open.key : null;
  const record = openKey === null ? undefined : rows.find((r) => keyOf(r) === openKey);
  const adding = !!open && "adding" in open;
  const editing = canEdit && (adding || (!!record && !!open && "key" in open && open.editing));
  const at = record ? shown.findIndex((r) => keyOf(r) === openKey) : -1;
  const step = (by: number) => (!editing && at >= 0 && shown[at + by] ? () => go({ key: keyOf(shown[at + by]), editing: false }) : undefined);

  const SortIcon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
  const cell = "border-r border-b px-3 text-left font-normal";
  const [first, ...rest] = columns;
  return (
    <div className="@container">
      {tabs.length > 1 && <CountTabs label={tabsLabel} value={tab} onChange={(t) => (setPicked(t), setQuery(""))} tabs={allFirst ? [all, ...counted] : [...counted, all]} />}
      <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-0 flex-1 basis-56 @2xl:max-w-80">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--color-text-secondary)" />
          <Input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <Button variant="outline" className="@max-2xl:hidden" disabled={!rows.length} onClick={download}>
          <Download aria-hidden />
          Download Excel
        </Button>
      </div>
      {shown.length ? (
        <table className="kf-table text-body-md text-(--color-text-primary)">
          <thead className="text-body-sm text-(--color-text-secondary)">
            <tr>
              <th className={cn(cell, "w-11 @max-sm:hidden")}><span className="sr-only">Number</span></th>
              <th scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className={cn(cell, "p-0 @max-sm:rounded-tl-[11px]", first.className)}>
                <button type="button" onClick={() => setDir(dir === "asc" ? "desc" : dir === "desc" ? null : "asc")} className="flex h-9 w-full items-center justify-between gap-2 px-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)">
                  {first.header}
                  <SortIcon aria-hidden className="size-3.5" />
                </button>
              </th>
              {rest.map((c) => <th key={c.header} scope="col" className={cn(cell, c.className, c.wide && "@max-2xl:hidden")}>{c.header}</th>)}
              <th className={cn(cell, "w-10")}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const key = keyOf(r);
              const on = key === openKey;
              return (
                <tr key={key} onClick={() => go({ key, editing: false })} className={cn("cursor-pointer transition-colors", on ? "bg-(--brand-300)" : "hover:bg-(--color-neutral-lightest)")}>
                  <td className={cn(cell, "text-center text-body-sm text-(--color-text-secondary) tabular-nums @max-sm:hidden")}>{i + 1}</td>
                  <th scope="row" className={cn(cell, "py-1")}>
                    {/* The row opens too; this is what the keyboard and a screen reader use. */}
                    <button type="button" aria-expanded={on} className="flex min-h-8 w-full items-center rounded-small text-left outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">{first.cell(r)}</button>
                  </th>
                  {rest.map((c) => <td key={c.header} className={cn(cell, "py-1.5", c.className, c.wide && "@max-2xl:hidden")}>{c.cell(r)}</td>)}
                  <td className={cn(cell, "px-0")}><ChevronRight aria-hidden className="mx-auto size-4 text-(--color-text-secondary)" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="rounded-large border border-(--color-border-default) px-4 py-10 text-center text-body-md text-(--color-text-secondary)">
          {words.length ? `Nothing matches “${query.trim()}”.` : `No ${noun}s yet.`}
        </p>
      )}

      <DetailDrawer
        plain
        open={here && ((adding && canEdit) || !!record)}
        onClose={() => go(null)}
        title={record ? nameOf(record) : `New ${noun}`}
        bar={adding ? `Add ${noun}` : editing ? "Editing" : at >= 0 ? `${at + 1} of ${shown.length}` : undefined}
        onPrev={step(-1)}
        onNext={step(1)}
        actions={canEdit && record && !editing && <button type="button" aria-label={`Edit ${nameOf(record)}`} title="Edit" onClick={() => go({ key: keyOf(record), editing: true })} className={roundBtn}><Pencil /></button>}
        footer={
          editing && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="lg" disabled={busy} onClick={() => go(record ? { key: keyOf(record), editing: false } : null)}>Cancel</Button>
              <Button size="lg" type="submit" form={`${noun}-${FORM}`} loading={busy}>Save</Button>
            </div>
          )
        }
      >
        <div className="mb-5 border-b border-(--color-border-default) pb-5">
          <h2 className="text-[24px] leading-[1.2] tracking-[-0.02em] text-(--color-text-primary)">{record ? nameOf(record) : `New ${noun}`}</h2>
          {record && <p className="mt-1 text-body-md text-(--color-text-secondary)">{underName(record)}</p>}
        </div>
        {editing ? (
          <div key={openKey ?? "new"}>
            {form(record, {
              id: `${noun}-${FORM}`,
              onDirty: setDirty,
              onBusy: setBusy,
              tab: tab === ALL ? undefined : tab,
              onSaved: (key, home) => {
                leave(key === undefined ? null : { key, editing: false });
                // It may be in another tab now: show that one.
                if (home && tab !== ALL) setPicked(home);
              },
            })}
          </div>
        ) : (
          record && view(record)
        )}
      </DetailDrawer>
      {leaving && <Ask title="Discard your changes?" text="What you changed here hasn’t been saved." keep="Keep editing" act="Discard" onClose={stay} onAct={async () => leave(leaving.to)} />}
    </div>
  );
}

/** Facts about a record: a small heading, then label and value rows in a box. */
export function Facts({ title, rows }: { title: string; rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <section className="mb-5 last:mb-0">
      <h3 className="mb-3 text-body-md font-medium text-(--color-text-primary)">{title}</h3>
      <dl className="overflow-hidden rounded-large border border-(--color-border-default) text-body-md text-(--color-text-primary)">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-10 items-center justify-between gap-4 border-b border-(--color-border-default) px-3 py-1.5 last:border-b-0">
            <dt className="shrink-0 text-(--color-text-secondary)">{r.label}</dt>
            <dd className="min-w-0 text-right tabular-nums">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
