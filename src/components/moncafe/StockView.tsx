"use client";
// One stock item in the side panel: its numbers at the chosen outlet, who sells it, and the menu items that use it.
import { useState } from "react";
import { Button } from "@/components/shadcn/button";
import { mc, useMc } from "@/lib/moncafe/client";
import { amount, atOutlet, COUNT_TEXT, manyUnits, NOT_SET, priceText, sellerNote, settled, supplierText, usedIn, type Seller, type StockCheck, type StockEntry } from "@/lib/moncafe/stockBook";
import { cn } from "@/lib/utils";
import { Picture } from "./DishView";

type Props = { item: StockEntry; outlet: string; /** Answers a "to check" note. Not given to people who can't edit. */ onSettle?: (next: StockEntry, toast: string) => Promise<void>; onEdit: () => void };

const title = "text-body-md font-medium text-(--color-text-primary)";
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const UsualChip = () => <span className="rounded-circle bg-(--color-neutral-light) px-2 py-0.5 text-body-sm font-normal text-(--color-text-secondary)">Usual</span>;

export function StockView({ item, outlet, onSettle, onEdit }: Props) {
  const a = atOutlet(item, outlet);
  const has = !!item.at[outlet];
  const n = (v?: number) => (v === undefined ? null : amount(v, a.unit));
  const facts: [string, string | null][] = [
    ["Minimum", n(a.min)],
    a.used !== undefined ? ["Used a day", `About ${amount(a.used, a.unit).replace(/^H/, "h")}`] : ["Below the minimum", a.low ? `${a.low.times || "None"} of the last ${a.low.of} counts` : null],
    ["Counted in", capital(manyUnits(a.unit))],
    ["Each one holds", a.holds ?? null],
    ["Where it’s kept", a.place ?? null],
    ["Count this item", has ? COUNT_TEXT[a.count] : null],
    ["Ask to recount above", n(a.recount)],
    ["Most that fits", n(a.most)],
  ];
  const settle = (index: number, seller: Seller, toast: string) => onSettle!({ ...item, sellers: item.sellers.map((s, i) => (i === index ? seller : s)) }, toast);
  return (
    <div className="divide-y divide-(--color-border-default) *:py-5">
      <div className="flex items-center gap-4 pt-0!">
        <Picture of={item.picture} className="size-[72px] rounded-large" />
        <div className="min-w-0">
          <h2 className="text-[24px] leading-[1.2] tracking-[-0.02em] text-(--color-text-primary)">{item.name}</h2>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">{supplierText(item) ?? "No supplier yet"}</p>
        </div>
      </div>
      <section>
        <h3 className={title}>At {outlet}</h3>
        {!has && <p className="mt-1 text-body-sm text-(--color-text-secondary)">This outlet has no numbers for it yet.</p>}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-body-sm text-(--color-text-secondary)">{k}</dt>
              <dd className={cn("mt-0.5 text-body-md", v ? "text-(--color-text-primary)" : "text-(--color-text-secondary)")}>{v ?? NOT_SET}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h3 className={title}>Suppliers</h3>
        {item.sellers.length ? (
          <ul className="mt-3 space-y-3">
            {item.sellers.map((s, i) => (
              <li key={i} className="space-y-3">
                {s.checks?.map((c) => <CheckBox key={c.title} check={c} onEdit={onEdit} onAnswer={onSettle && ((fix) => settle(i, settled(s, c, fix), fix ? "Saved" : "Kept as it is"))} />)}
                <div className="flex items-center justify-between gap-3 rounded-large border border-(--color-border-default) px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-body-md font-medium text-(--color-text-primary)">
                      {s.name || "Supplier not set"}
                      {i === 0 && s.name && <UsualChip />}
                    </p>
                    <p className="mt-0.5 text-body-sm text-(--color-text-secondary)">{sellerNote(s)}</p>
                  </div>
                  <p className={cn("shrink-0 text-body-md tabular-nums", s.price === undefined && "text-(--color-text-secondary)")}>{priceText(s, a.unit) ?? "No price"}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-body-md text-(--color-text-secondary)">{item.made ? "Made in your kitchen, so it’s counted but never ordered." : "Nobody yet. Add who you buy it from."}</p>
        )}
      </section>
      <UsedIn item={item} />
    </div>
  );
}

const FEW = 4;
function UsedIn({ item }: { item: StockEntry }) {
  const { data: menu } = useMc(() => mc.menu(), "", "menu");
  const [all, setAll] = useState(false);
  if (!menu) return null;
  const dishes = usedIn(item, menu);
  const more = dishes.length - FEW;
  return (
    <section>
      <h3 className={title}>Used in</h3>
      {dishes.length ? (
        <p className="mt-2 text-body-md text-(--color-text-primary)">
          {(all || more <= 1 ? dishes : dishes.slice(0, FEW)).join(", ")}
          {more > 1 && !all && (
            <>
              {" and "}
              <button type="button" onClick={() => setAll(true)} className="rounded-small underline underline-offset-2 outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">{more} more</button>
            </>
          )}
        </p>
      ) : (
        <p className="mt-2 text-body-md text-(--color-text-secondary)">No menu item uses it.</p>
      )}
    </section>
  );
}

/** "This looks like the price of 2 bags": use the fix, or keep what's there. */
function CheckBox({ check, onAnswer, onEdit }: { check: StockCheck; onAnswer?: (fix: boolean) => Promise<void>; onEdit: () => void }) {
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState("");
  const answer = (which: "yes" | "no", fix: boolean) => {
    setBusy(which);
    setError("");
    onAnswer?.(fix)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(null));
  };
  return (
    <div className="rounded-large bg-(--color-neutral-lightest) p-4">
      <p className={title}>{check.title}</p>
      <p className="mt-1 text-body-md text-(--color-text-secondary)">{check.text}</p>
      {error && <p role="alert" className="mt-2 text-body-md text-(--color-text-danger)">{error}</p>}
      {onAnswer && (
        <div className="mt-3 flex flex-wrap gap-2">
          {/* Without a fix, the first button keeps things as they are and the second opens the form. */}
          <Button variant="outline" loading={busy === "yes"} disabled={!!busy} onClick={() => answer("yes", !!check.fix)}>{check.yes}</Button>
          <Button variant="outline" loading={busy === "no"} disabled={!!busy} onClick={() => (check.fix ? answer("no", false) : onEdit())}>{check.no}</Button>
        </div>
      )}
    </div>
  );
}
