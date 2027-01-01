"use client";
// One menu item in the side panel: its picture, and what one serving uses, part by part.
import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { amountText, groupsOf, sameName, type Dish, type Line, type MenuBook } from "@/lib/moncafe/menuBook";
import { pictureSrc } from "@/lib/moncafe/pictures";
import { cn } from "@/lib/utils";

export const plural = (n: number) => `${n} ingredient${n === 1 ? "" : "s"}`;
export const usesTitle = (section: string) => `What one ${/^trays?$/i.test(section) ? "tray" : "serving"} uses`;

/** A picture on white (they're cut out for a light page), or an empty tile. Decorative: the name is beside it. */
export function Picture({ of, className }: { of?: string; className?: string }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center overflow-hidden rounded-medium border border-(--color-border-default)", of ? "bg-white" : "bg-(--color-neutral-lightest)", className)}>
      {of ? (
        // eslint-disable-next-line @next/next/no-img-element -- already small, or a data URL
        <img src={pictureSrc(of)} alt="" loading="lazy" className="size-full object-contain" />
      ) : (
        <UtensilsCrossed className="size-[45%] text-(--color-text-secondary) opacity-50" />
      )}
    </span>
  );
}

export function DishView({ dish, book, onSettle }: { dish: Dish; book: MenuBook; /** Answers the "to check" note. Not given to people who can't edit. */ onSettle?: (next: Dish, toast: string) => Promise<void> }) {
  const groups = groupsOf(dish, book);
  // Short parts start open; a long sauce is one press away.
  const [closed, setClosed] = useState<string[]>(() => (groups.length > 1 || dish.own.length ? groups.filter((g) => g.lines.length > 3).map((g) => g.part.id) : []));
  const row = "border-b border-(--color-border-default) last:border-b-0";
  const lines = (list: Line[]) =>
    list.map((l, i) => (
      <tr key={`${l.item}${i}`} className={row}>
        <th scope="row" className="px-3 py-1.5 text-left font-normal">
          <span className="flex items-center gap-2.5">
            <Picture of={book.items.find((x) => sameName(x.name, l.item))?.picture} className="size-7" />
            {l.item}
          </span>
        </th>
        <td className="px-3 text-right whitespace-nowrap tabular-nums">{amountText(l)}</td>
      </tr>
    ));
  return (
    <>
      <div className="flex items-center gap-4 border-b border-(--color-border-default) pb-5">
        <Picture of={dish.picture} className="size-[72px] rounded-large" />
        <div className="min-w-0">
          <h2 className="text-[24px] leading-[1.2] tracking-[-0.02em] text-(--color-text-primary)">{dish.name}</h2>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">{dish.section}</p>
        </div>
      </div>
      {dish.check && <CheckNote key={dish.id} dish={dish} onSettle={onSettle} />}
      <h3 className="mt-5 mb-3 text-body-md font-medium text-(--color-text-primary)">{usesTitle(dish.section)}</h3>
      {groups.length || dish.own.length ? (
        <div className="overflow-hidden rounded-large border border-(--color-border-default)">
          <table className="w-full text-body-md text-(--color-text-primary)">
            <thead className="bg-(--color-neutral-lightest) text-body-sm text-(--color-text-secondary)">
              <tr className="border-b border-(--color-border-default)">
                <th scope="col" className="h-9 px-3 text-left font-normal">Stock item</th>
                <th scope="col" className="px-3 text-right font-normal">Amount</th>
              </tr>
            </thead>
            {groups.map((g) => {
              const shut = closed.includes(g.part.id);
              const Icon = shut ? ChevronRight : ChevronDown;
              return (
                <tbody key={g.part.id} className={row}>
                  <tr className={cn("bg-(--color-neutral-lightest)", !shut && row)}>
                    <th colSpan={2} scope="colgroup" className="p-0 font-normal">
                      <button type="button" aria-expanded={!shut} onClick={() => setClosed(shut ? closed.filter((x) => x !== g.part.id) : [...closed, g.part.id])} className="flex min-h-9 w-full items-center gap-2.5 px-3 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)">
                        <Icon aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 font-medium">{g.part.name}</span>
                        <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{plural(g.lines.length)}</span>
                      </button>
                    </th>
                  </tr>
                  {!shut && lines(g.lines)}
                </tbody>
              );
            })}
            {dish.own.length > 0 && (
              <tbody>
                {groups.length > 0 && (
                  <tr className={cn("bg-(--color-neutral-lightest)", row)}>
                    <th colSpan={2} scope="colgroup" className="h-9 px-3 text-left font-medium">Other ingredients</th>
                  </tr>
                )}
                {lines(dish.own)}
              </tbody>
            )}
          </table>
        </div>
      ) : (
        <p className="text-body-md text-(--color-text-secondary)">Not added yet. Until it is, KoreFi can’t tell how much stock a sale of this uses.</p>
      )}
    </>
  );
}

/** "This tray lists no pot stickers": add the missing ingredient, or say the recipe is right. */
function CheckNote({ dish, onSettle }: { dish: Dish; onSettle?: (next: Dish, toast: string) => Promise<void> }) {
  const [busy, setBusy] = useState<"add" | "right" | null>(null);
  const [error, setError] = useState("");
  const { check, ...rest } = dish;
  if (!check) return null;
  const settle = (what: "add" | "right", next: Dish, toast: string) => {
    setBusy(what);
    setError("");
    onSettle?.(next, toast)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(null));
  };
  const { add } = check;
  return (
    <div className="mt-5 rounded-large border border-(--color-warning-light) bg-(--color-warning-lightest) p-4">
      <p className="text-body-md text-(--color-text-primary)">{check.text}</p>
      {error && <p role="alert" className="mt-2 text-body-md text-(--color-text-danger)">{error}</p>}
      {onSettle && (
        <div className="mt-3 flex flex-wrap gap-2">
          {add && (
            <Button variant="outline" loading={busy === "add"} disabled={!!busy} onClick={() => settle("add", { ...rest, own: [...dish.own, add] }, `${add.item} added`)}>
              <Plus aria-hidden />
              Add {add.item.toLowerCase()}
            </Button>
          )}
          <Button variant="outline" loading={busy === "right"} disabled={!!busy} onClick={() => settle("right", rest, "Marked as right")}>It’s right</Button>
        </div>
      )}
    </div>
  );
}
