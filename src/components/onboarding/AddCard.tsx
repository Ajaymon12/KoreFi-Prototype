"use client";
// "Add everything you have": a website and any files, read one by one. In the first step what's found is saved and then
// checked with the details. Later it's shown next to what KoreFi already has, and saved once they've checked it.
import { useRef, useState } from "react";
import { Check, CircleAlert, LoaderCircle, X } from "lucide-react";
import { TextField } from "@/components/ui/TextField";
import { mc } from "@/lib/moncafe/client";
import { joinOutlets, mergeFound } from "@/lib/moncafe/found";
import { noteMax } from "@/lib/moncafe/knowledge";
import { parseMenu } from "@/lib/moncafe/menuText";
import { extOf, FILE_BYTES_MAX, FILES_MAX, READABLE, type Found, type SetupAnswer, type SetupNote, type SetupView } from "@/lib/moncafe/setup";
import { TIMEZONES } from "@/lib/moncafe/time";
import { cn } from "@/lib/utils";
import { MenuEditor } from "./MenuEditor";
import { NoteArea, NOTE_FIELDS } from "./NoteArea";
import { plainCard as card, plainField, plainInline, plainPrimary, plainSecondary, plainText } from "./PlainPage";
import { count } from "./SalesUpload";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Asia/Calcutta", "Asia/Kolkata");
const SIDE = 2200;
const AT_ONCE = 3;

/** A phone photo is far bigger than reading it needs, and than one request may be. */
async function smaller(f: File): Promise<File> {
  if (!["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(extOf(f.name))) return f;
  const img = await createImageBitmap(f).catch(() => null);
  // Only Safari opens an iPhone's HEIC photos. KoreFi can read them as they are.
  if (!img) return f;
  const scale = Math.min(1, SIDE / Math.max(img.width, img.height));
  if (scale === 1 && f.size < 900_000) return f;
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82));
  return blob ? new File([blob], f.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : f;
}

type Item = { id: number; name: string; file: File; state: "waiting" | "reading" | "read" | "sales" | "failed"; found?: Found; note?: string };
/** Not when the file itself is the problem. */
const canRetry = (i: Item) => i.state === "failed" && READABLE.includes(extOf(i.name)) && i.file.size <= FILE_BYTES_MAX;
type Site = { address: string; state: "reading" | "read" | "failed"; found?: Found; note?: string };

const lines = (s = "") => s.split("\n").filter((l) => l.trim()).length;
const ONE: Partial<Record<SetupNote, string>> = { recipes: "recipe", howTo: "how-to", suppliers: "supplier", opening: "opening task" };
/** "12 recipes, 3 suppliers" */
function says(f: Found): string {
  const items = parseMenu(f.notes.menu ?? "").reduce((n, s) => n + s.items.length, 0);
  const parts = [f.outlets.length && count(f.outlets.length, "outlet"), items && count(items, "menu item"), ...(Object.keys(ONE) as SetupNote[]).map((n) => lines(f.notes[n]) && count(lines(f.notes[n]), ONE[n]!))].filter(Boolean);
  return `${parts.join(", ") || "About your restaurant"}${f.cut ? ". It's long, so only the first part was read. Split it to add the rest" : ""}`;
}

type Props = { view: SetupView; busy: boolean; answer: (a: SetupAnswer) => Promise<boolean>; /** Files with sales in them, for the sales upload. */ onSales: (files: File[]) => void; /** Writing it themselves instead. */ onType?: () => void; onClose?: () => void };

export function AddCard({ view, busy, answer, onSales, onType, onClose }: Props) {
  const first = !view.done.includes("read");
  const input = useRef<HTMLInputElement>(null);
  const ids = useRef(0);
  const [website, setWebsite] = useState("");
  const [site, setSite] = useState<Site | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const [checking, setChecking] = useState<Found[] | null>(null);
  const off = busy || working;

  const add = async (list: File[]) => {
    setError(items.length + list.length > FILES_MAX ? `KoreFi takes ${FILES_MAX} files at a time. Add the rest after these.` : "");
    const next = await Promise.all(
      list.slice(0, FILES_MAX - items.length).map(async (f): Promise<Item> => {
        const file = await smaller(f);
        const bad = extOf(f.name) === "doc" ? "Save it as .docx or PDF and add it again" : !READABLE.includes(extOf(f.name)) ? "KoreFi can't read this kind of file" : file.size > FILE_BYTES_MAX ? "Over 4 MB. Split it, or save a smaller copy" : "";
        return { id: ids.current++, name: f.name, file, state: bad ? "failed" : "waiting", note: bad || undefined };
      }),
    );
    setItems((x) => [...x, ...next]);
  };

  /** Everything read is in hand: saved in the first step, shown to check after it. */
  const finish = async (s: Site | null, list: Item[]) => {
    const founds = [s?.found, ...list.map((i) => i.found)].filter((f) => !!f);
    const sales = list.filter((i) => i.state === "sales").map((i) => i.file);
    if (!founds.length && !first) return onSales(sales);
    // In the first step the details come next, so this is only for what they can't show: files that don't agree.
    const merged = mergeFound(view.notes, founds);
    if (!first || Object.keys(merged.twice).length) return setChecking(founds);
    const ok = await answer({ step: "read", from: fromOf(s, list), notes: merged.notes, outlets: joinOutlets(founds), timezone: founds.find((f) => f.timezone)?.timezone || zone() });
    if (ok && sales.length) onSales(sales);
  };

  const read = async () => {
    if (off) return;
    setWorking(true);
    setError("");
    const address = website.trim();
    let s = address && !(site?.state === "read" && site.address === address) ? ({ address, state: "reading" } as Site) : address ? site : null;
    const list = items.map((i) => ({ ...i }));
    const jobs: (() => Promise<void>)[] = [];
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
    if (s?.state === "reading")
      jobs.push(async () => {
        setSite(s);
        const got = await mc.readSetup({ website: address }).catch(why);
        s = typeof got === "string" ? { address, state: "failed", note: got } : "found" in got ? { address, state: "read", found: got.found, note: says(got.found) } : null;
        setSite(s);
      });
    for (const i of list.filter((i) => i.state === "waiting" || canRetry(i)))
      jobs.push(async () => {
        const show = (patch: Partial<Item>) => {
          Object.assign(i, patch);
          setItems((x) => x.map((y) => (y.id === i.id ? { ...i } : y)));
        };
        show({ state: "reading", note: undefined });
        const got = await mc.readSetup({ file: i.file }).catch(why);
        show(typeof got === "string" ? { state: "failed", note: got } : "sales" in got ? { state: "sales", note: first ? "Sales. You'll check these after setup" : "Sales. You'll check these next" } : { state: "read", found: got.found, note: says(got.found) });
      });
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
    // Something didn't work: they see which, and choose to try again or go on without it.
    if (s?.state !== "failed" && !list.some((i) => i.state === "failed")) await finish(s, list);
    setWorking(false);
  };

  if (checking) return <FoundCard view={view} founds={checking} from={fromOf(site, items)} busy={busy} onBack={() => setChecking(null)} answer={async (a) => { if (await answer(first ? { step: "read", from: a.from, notes: a.notes, outlets: joinOutlets(checking), timezone: checking.find((f) => f.timezone)?.timezone || zone() } : a)) onSales(items.filter((i) => i.state === "sales").map((i) => i.file)); }} />;

  const failed = !working && (site?.state === "failed" || items.some((i) => i.state === "failed"));
  const some = site?.state === "read" || items.some((i) => i.state === "read" || i.state === "sales");
  const todo = items.some((i) => i.state === "waiting" || canRetry(i)) || (!!website.trim() && site?.state !== "read");
  const stuck = failed && some && !todo;
  const reading = items.filter((i) => i.state === "reading" || i.state === "waiting").length + (site?.state === "reading" ? 1 : 0);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void read();
      }}
      className={cn(card, "flex w-full flex-col gap-4 p-4 sm:p-5")}
    >
      <TextField className={plainField} label="Your website" type="url" inputMode="url" autoComplete="url" placeholder="beanbar.com" value={website} disabled={off} onChange={(e) => (setWebsite(e.target.value), setSite(null))} />
      {site && site.state !== "reading" && <State state={site.state}>{site.note}</State>}
      <div
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!off) void add([...e.dataTransfer.files]);
        }}
        className={cn("flex flex-col items-center gap-3 rounded-large border border-dashed px-4 py-6 text-center", over ? "border-(--color-primary) bg-(--color-primary)/8" : "border-black/20 dark:border-white/20")}
      >
        <div>
          <p className="font-medium">Drop everything you have</p>
          <p className="mt-0.5 text-body-sm text-balance text-(--color-text-secondary)">Menus, recipes, how-tos, supplier lists, checklists, sales. KoreFi sorts them for you. PDF, photo, Word, Excel or text.</p>
        </div>
        <button type="button" disabled={off} onClick={() => input.current?.click()} className={cn(plainSecondary, plainInline)}>{items.length ? "Add more files" : "Choose files"}</button>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          aria-label="Files about your restaurant"
          accept={`image/*,${READABLE.map((x) => `.${x}`).join(",")}`}
          onChange={(e) => {
            // Copied first: clearing the field, so the same file can be chosen again, empties its list.
            const list = [...(e.target.files ?? [])];
            e.target.value = "";
            void add(list);
          }}
        />
      </div>
      {items.length > 0 && (
        <ul aria-label="Your files" className="flex flex-col gap-3">
          {items.map((i) => (
            <li key={i.id} className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate">{i.name}</p>
                {i.state !== "waiting" && <State state={i.state}>{i.state === "reading" ? "Reading…" : i.note}</State>}
              </div>
              {!off && (
                <button type="button" aria-label={`Remove ${i.name}`} onClick={() => setItems(items.filter((x) => x.id !== i.id))} className="grid size-6 shrink-0 place-items-center rounded-medium text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
                  <X aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-(--color-text-danger)">{error}</p>}
      {!stuck && <button type="submit" disabled={off || (!todo && !some)} className={plainPrimary}>{working ? "Reading…" : failed && !items.some((i) => i.state === "waiting") && todo ? "Try again" : "Read it for me"}</button>}
      <p role="status" className={working ? "text-center text-body-sm text-(--color-text-secondary)" : "sr-only"}>{working && reading > 0 ? `${reading} left to read. Each one can take up to a minute.` : ""}</p>
      {failed && some && <button type="button" disabled={off} onClick={() => void finish(site, items)} className={stuck ? plainPrimary : plainSecondary}>Carry on without {items.filter((i) => i.state === "failed").length + (site?.state === "failed" ? 1 : 0) > 1 ? "those" : "it"}</button>}
      {!working && (
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <button type="button" disabled={busy} onClick={() => (first ? void answer({ step: "read", timezone: zone() }) : onType?.())} className={plainText}>I&apos;ll type it in</button>
          <button type="button" disabled={busy} onClick={() => (first ? void answer({ step: "skip", timezone: zone() }) : onClose?.())} className={plainText}>{first ? "Skip for now" : "Not now"}</button>
        </div>
      )}
    </form>
  );
}

/** "beanbar.com and 3 files" */
const fromOf = (s: Site | null, list: Item[]) => {
  const files = list.filter((i) => i.state === "read").length;
  return [s?.state === "read" && s.address.replace(/^https?:\/\//i, "").replace(/\/.*$/, ""), files && count(files, "file")].filter(Boolean).join(" and ");
};

function State({ state, children }: { state: Item["state"]; children: React.ReactNode }) {
  const Icon = state === "reading" ? LoaderCircle : state === "failed" ? CircleAlert : Check;
  return (
    <p role={state === "failed" ? "alert" : undefined} className={cn("flex items-start gap-1.5 text-body-sm", state === "failed" ? "text-(--color-text-danger)" : "text-(--color-text-secondary)")}>
      <Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", state === "reading" && "motion-safe:animate-spin", (state === "read" || state === "sales") && "text-(--color-success-default)")} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

// ───────────────────────── Check what was found ─────────────────────────

/** The versions that weren't used, so they can be put back. */
const Others = ({ title, list }: { title: string; list: string[] }) => (
  <div className="rounded-medium bg-[#f7f5f3] px-3 py-2 text-body-sm dark:bg-white/5">
    <p className="font-medium">{title}</p>
    <ul className="max-h-40 overflow-y-auto break-words text-(--color-text-secondary)">{list.map((l, i) => <li key={i}>{l}</li>)}</ul>
  </div>
);

function FoundCard({ view, founds, from, busy, answer, onBack }: { view: SetupView; founds: Found[]; from: string; busy: boolean; answer: (a: Extract<SetupAnswer, { step: "knowledge" }>) => void; onBack: () => void }) {
  const [merged] = useState(() => mergeFound(view.notes, founds));
  const [notes, setNotes] = useState(merged.notes);
  const { fresh, replaced, twice } = merged;
  const outlets = joinOutlets(founds);
  const added = outlets.filter((o) => !view.outlets.some((x) => x.name.toLowerCase() === o.name.toLowerCase()));
  const hours = outlets.filter((o) => (o.weekdays || o.weekends) && view.outlets.some((x) => x.name.toLowerCase() === o.name.toLowerCase() && !x.weekdays && !x.weekends));
  // The time zone came from their computer if they skipped setup, so an address knows better.
  const timezone = view.skipped && !view.checked ? founds.find((f) => f.timezone && f.timezone !== view.timezone)?.timezone : undefined;
  const nothing = !fresh.length && !added.length && !hours.length && !timezone;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "knowledge", notes: Object.fromEntries(fresh.map((n) => [n, notes[n]])), outlets: [...added, ...hours], timezone, from });
      }}
      className={cn(card, "flex w-full flex-col gap-5 p-4 sm:p-5")}
    >
      <p>{nothing ? "KoreFi already knows everything in there. There's nothing new to save." : view.done.includes("read") ? "Here's what I found, together with what you already had. Change anything that's off." : "Some of your files don't agree. Check those, and change anything else that's off."}</p>
      {(added.length > 0 || hours.length > 0 || timezone) && (
        <ul className="list-disc space-y-1 pl-5">
          {added.map((o) => <li key={o.name}>{`New outlet: ${o.name}${o.weekdays || o.weekends ? ` (${[o.weekdays && `weekdays ${o.weekdays}`, o.weekends && `weekends ${o.weekends}`].filter(Boolean).join(", ")})` : ""}`}</li>)}
          {hours.map((o) => <li key={o.name}>{`Hours for ${o.name}: ${[o.weekdays && `weekdays ${o.weekdays}`, o.weekends && `weekends ${o.weekends}`].filter(Boolean).join(", ")}`}</li>)}
          {timezone && <li>{`Time zone: ${TIMEZONES.find((t) => t.value === timezone)?.label}`}</li>}
        </ul>
      )}
      {fresh.map((n) => (
        <div key={n} className="flex flex-col gap-1.5">
          {n === "menu" ? <MenuEditor value={notes.menu} onChange={(menu) => setNotes((x) => ({ ...x, menu }))} /> : <NoteArea id={`found-${n}`} label={NOTE_FIELDS[n].label} max={noteMax(n)} value={notes[n]} onChange={(v) => setNotes((x) => ({ ...x, [n]: v }))} />}
          {replaced[n] && <Others title="Replaces what you had:" list={replaced[n]} />}
          {twice[n] && <Others title="Another of your files says:" list={twice[n]} />}
        </div>
      ))}
      {!nothing && <button type="submit" disabled={busy} className={plainPrimary}>{busy ? "Saving…" : "Save"}</button>}
      <button type="button" disabled={busy} onClick={onBack} className={cn(plainText, "self-center")}>Back to my files</button>
    </form>
  );
}
