"use client";
// The menu in setup's details card: sections to scan, each opened on its own to change.
import { useEffect, useRef, useState } from "react";
import { fieldClass, FieldShell, TextField } from "@/components/ui/TextField";
import { FIELD_MAX, noteMax } from "@/lib/moncafe/knowledge";
import { menuItems, menuText, parseMenu } from "@/lib/moncafe/menuText";
import { cn } from "@/lib/utils";
import { plainField, plainInline, plainSecondary, plainText } from "./PlainPage";

const FIRST = 5;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** `text` is the items as typed, one per line. */
type Row = { id: number; name: string; text: string };
const toText = (rows: Row[]) => menuText(rows.map((r) => ({ name: r.name, items: menuItems(r.text) })));

export function MenuEditor({ value, onChange }: { value: string; onChange: (menu: string) => void }) {
  const [rows, setRows] = useState<Row[]>(() => parseMenu(value).map((s, id) => ({ id, name: s.name, text: s.items.join("\n") })));
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const nextId = useRef(rows.length);
  const box = useRef<HTMLDivElement>(null);
  const closed = useRef<number | null>(null);
  // The keyboard goes into the section being opened, and back to its Edit button after.
  useEffect(() => {
    if (open !== null) box.current?.querySelector<HTMLElement>("input")?.focus();
    else if (closed.current !== null) box.current?.querySelector<HTMLElement>(`[data-edit="${closed.current}"], [data-add]`)?.focus();
    closed.current = open;
  }, [open]);

  const change = (next: Row[]) => {
    const text = toText(next);
    // Full, like a field at its maxLength.
    if (text.length > noteMax("menu") && text.length > toText(rows).length) return;
    setRows(next);
    onChange(text);
  };
  const set = (id: number, patch: Partial<Row>) => change(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const close = () => {
    const kept = rows.filter((r) => r.name.trim() || r.text.trim());
    if (kept.length < rows.length) change(kept);
    setOpen(null);
  };
  const add = () => {
    const id = nextId.current++;
    setRows([...rows.filter((r) => r.name.trim() || r.text.trim()), { id, name: "", text: "" }]);
    setAll(true);
    setOpen(id);
  };
  const total = rows.reduce((n, r) => n + menuItems(r.text).length, 0);
  const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
  return (
    <div ref={box} role="group" aria-labelledby="setup-menu-title" className="flex flex-col gap-3">
      <div>
        <p id="setup-menu-title" className="font-medium">Menu</p>
        <p className="text-body-sm text-(--color-text-secondary)">{rows.length ? `${count(total, "item")} in ${count(rows.length, "section")}. KoreFi uses this to answer your staff.` : "Nothing here yet."}</p>
      </div>
      {rows.length > 0 && (
        <ul className="divide-y divide-[#e9e5e2] border-y border-[#e9e5e2] dark:divide-white/8 dark:border-white/8">
          {shown.map((r) => {
            const items = menuItems(r.text);
            const title = r.name.trim() || "Other items";
            return open === r.id ? (
              <li key={r.id} className="flex flex-col gap-4 py-4">
                <TextField className={plainField} label="Section" placeholder="Coffee" value={r.name} maxLength={FIELD_MAX} onChange={(e) => set(r.id, { name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), close())} />
                <FieldShell id="setup-menu-items" label="Items, one per line">
                  <textarea id="setup-menu-items" rows={Math.min(10, Math.max(3, r.text.split("\n").length + 1))} value={r.text} placeholder={"Latte\nCappuccino"} onChange={(e) => set(r.id, { text: e.target.value })} className={cn(fieldClass, plainField, "h-auto py-3")} />
                </FieldShell>
                <div className="flex items-center gap-4">
                  <button type="button" onClick={close} className={cn(plainSecondary, plainInline)}>Done</button>
                  <button type="button" onClick={() => (change(rows.filter((x) => x.id !== r.id)), setOpen(null))} className={plainText}>Remove section</button>
                </div>
              </li>
            ) : (
              <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[9rem_1fr_auto]">
                <p className="min-w-0 break-words font-medium">{title}</p>
                <p className="order-last col-span-2 line-clamp-2 min-w-0 break-words text-(--color-text-secondary) sm:order-none sm:col-span-1">{items.join(", ") || "No items"}</p>
                <button type="button" data-edit={r.id} aria-label={`Edit ${title}`} onClick={() => setOpen(r.id)} className={cn(plainText, "self-start")}>Edit</button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {shown.length < rows.length && <button type="button" onClick={() => setAll(true)} className={plainText}>{`Show all ${rows.length} sections`}</button>}
        <button type="button" data-add onClick={add} className={plainText}>Add a section</button>
      </div>
    </div>
  );
}
