"use client";
// A manager checks the order from a count: the amounts and the total, then the message to the supplier, which they can
// change, then approves it (Figma "3. Stock and the order", 3.3 to 3.6). It's emailed when
// the supplier's address is saved there and Gmail is connected (Integrations → Gmail). On a demo it also shows in the supplier inbox. Prices are from My restaurant → Vendors.

import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, Minus, Plus, SquarePen } from "lucide-react";
import { asset } from "@/lib/asset";
import { after, casesText, firstName, isSample, orderLines, whyText, type ManagerState, type OrderLine } from "@/lib/moncafe/managerPractice";
import { dayText } from "@/lib/moncafe/delivery";
import { draftMessage, MAX_SUBJECT, MAX_TEXT, money, packText, priceOf, totalOf, type OrderMessage } from "@/lib/moncafe/orderMessage";
import { NEXT } from "@/lib/moncafe/demoLock";
import type { OutletStock } from "@/lib/moncafe/stock";
import type { VendorsView } from "@/lib/moncafe/vendors";
import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { Done, Muted } from "./ManagerShifts";
import { Button, Card, css, Notice, RoundButton, Row, Sheet } from "./phoneParts";
import { amount, when } from "./stockParts";
import { clock, Picture, staff } from "./staffParts";

export type Approve = (stock: OutletStock, cases: Record<string, number>, message: OrderMessage, supplier: string) => Promise<string>;
const RESTAURANT = "Mon’ Cafe";
const VENDORS = [...new Set(COUNT_ITEMS.map((i) => i.supplier).filter(Boolean))];
const CHANNELS = [["Email", "email", "#f5660a"], ["WhatsApp", "whatsapp", ""], ["iMessage", "imessage", "#34c759"]] as const;
const box = "w-full rounded-[12px] border border-[#c7c7c7] bg-[#f7f5f3] px-4 focus:border-[#1f1c1a] focus:outline-none";

/** On the delivery day: what's left by then, what the order adds, and the minimum as a line. */
function Level({ l, n }: { l: OrderLine; n: number }) {
  const left = after(l, 0);
  const then = after(l, n);
  const full = Math.max(then, l.line.low ?? 0, 1) / 0.875;
  const at = (x: number) => `${(x / full) * 100}%`;
  return (
    <div aria-hidden className="relative h-[14px]">
      <span className="absolute inset-x-0 top-[3px] h-2 rounded bg-[#f4e6db]" />
      <span className="absolute top-[3px] left-0 h-2 rounded bg-[#f5660a]" style={{ width: at(then) }} />
      <span className="absolute top-[3px] left-0 h-2 rounded bg-[#d9a878]" style={{ width: at(left) }} />
      {l.line.low != null && <span className="absolute top-0 h-[14px] w-0.5 rounded-[1px] bg-[#1f1c1a]" style={{ left: at(l.line.low) }} />}
    </div>
  );
}

const Vendor = ({ name, detail }: { name: string; detail: string }) => (
  <div className="flex min-h-[60px] items-center gap-3 py-2.5">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={asset("/phone/vendor.webp")} alt="" width={32} height={32} className="rounded-[8px] mix-blend-multiply" />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-[15px] font-medium">{name}</span><span className="text-[13px] text-[#6f6f6f]">{detail}</span></span>
  </div>
);

function EditMessage({ m, onSave, onClose }: { m: OrderMessage; onSave: (m: OrderMessage) => void; onClose: () => void }) {
  const [subject, setSubject] = useState(m.subject);
  const [text, setText] = useState(m.text);
  return (
    <Sheet title="Message" detail="Only for this order" onClose={onClose}>
      <div className="flex gap-2">
        <Button kind="glass" onClick={onClose}>Cancel</Button>
        <Button kind="orange" disabled={!subject.trim() || !text.trim()} onClick={() => onSave({ subject: subject.trim(), text: text.trim() })}>Save</Button>
      </div>
      <label className="flex flex-col gap-1 text-[13px] text-[#6f6f6f]">Subject<input value={subject} maxLength={MAX_SUBJECT} onChange={(e) => setSubject(e.target.value)} className={`${box} h-12 text-[16px] font-medium text-[#1f1c1a]`} /></label>
      <textarea aria-label="Message" value={text} maxLength={MAX_TEXT} rows={14} onChange={(e) => setText(e.target.value)} className={`${box} resize-none py-3 text-[16px] leading-[21px] text-[#1f1c1a]`} />
    </Sheet>
  );
}

const Words = ({ m }: { m: OrderMessage }) => (
  <>
    <div className="flex flex-col gap-0.5 py-3"><span className="text-[13px] text-[#6f6f6f]">Subject</span><span className="text-[15px] font-medium [overflow-wrap:anywhere]">{m.subject}</span></div>
    <p className="py-3 text-[15px] leading-[21px] [overflow-wrap:anywhere] whitespace-pre-line">{m.text}</p>
  </>
);

export function OrderScreen({ s, stock, onSeen, approve, onBack }: { s: ManagerState; stock: OutletStock; /** "Not now". */ onSeen: () => void; /** Gives back what to say about the Google Sheet. */ approve: Approve; onBack: () => void }) {
  const [all] = useState(() => orderLines(stock));
  const [cases, setCases] = useState<Record<string, number>>(() => Object.fromEntries(all.filter((l) => l.cases).map((l) => [l.line.key, l.cases])));
  const [sheet, setSheet] = useState<"add" | "review" | "edit" | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");
  const [soon, setSoon] = useState("");
  /** The vendor they picked. "": the usual one. */
  const [pick, setPick] = useState("");
  /** Their own wording, until they change an amount or the vendor: then it would say the wrong order. */
  const [edited, setEdited] = useState<OrderMessage | null>(null);
  const [redone, setRedone] = useState(false);

  /** null: still looking. "": couldn't find out. */
  const [vendors, setVendors] = useState<VendorsView | "" | null>(null);
  useEffect(() => {
    let on = true;
    fetch("/api/moncafe/vendors", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      // 503: this computer has no database, so nothing is saved or sent.
      .then(async (r): Promise<VendorsView | ""> => (r.ok ? await r.json() : r.status === 503 ? { vendors: [], sending: false } : ""))
      .catch((): "" => "")
      .then((v) => on && setVendors(v));
    return () => {
      on = false;
    };
  }, []);

  const order = s.orders[stock.id];
  const picked = order?.cases ?? cases;
  const real = stock.order?.id === stock.id ? stock.order : undefined;
  const list = (vendors && vendors.vendors) || [];
  const theirs = order ? undefined : list.find((v) => v.name === pick);
  const shown = all.filter((l) => l.line.key in picked).map((l) => (theirs ? { ...l, line: { ...l.line, price: theirs.items.find((i) => i.name === l.line.name)?.price } } : l));
  const chosen = shown.filter((l) => picked[l.line.key] > 0);
  const lines = chosen.map((item) => ({ item, n: picked[item.line.key] }));
  const total = money(totalOf(lines));
  const vendor = pick || [...new Set(real ? real.lines.map((l) => l.supplier) : chosen.map((l) => l.supplier))].join(" and ") || VENDORS[0];
  const items = `${chosen.length} ${chosen.length === 1 ? "item" : "items"}`;
  const still = all.filter((l) => l.line.low != null && after(l, picked[l.line.key] ?? 0) < l.line.low).length;
  const message = edited ?? draftMessage({ outlet: stock.outlet, restaurant: RESTAURANT, supplier: vendor, by: s.name, lines, date: new Date() });
  const sample = isSample(stock);
  /** Where a real email goes. "": it doesn't. */
  const to = (!sample && vendors && vendors.sending && list.find((v) => v.name === vendor)?.email) || "";

  const change = (l: OrderLine, by: number) => {
    setCases((c) => ({ ...c, [l.line.key]: Math.min(99, Math.max(0, (c[l.line.key] ?? 0) + by)) }));
    rewrite();
  };
  const rewrite = () => {
    if (edited) setRedone(true);
    setEdited(null);
  };
  const yes = async () => {
    setSaving(true);
    setProblem("");
    try {
      setSaid(await approve(stock, cases, message, vendor));
      setSheet(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
    setSaving(false);
  };
  const sent = real?.message;
  const email = real?.email;
  const note = email ? (email.ok ? `Emailed to ${email.to}.` : `The order is approved, but the email to ${email.to} didn’t go out.`) : sample ? `Practice. Nothing was sent to ${vendor}.` : `Saved. It wasn’t emailed to ${vendor}.`;

  return (
    <>
      <div className={`${staff.scroll} ${staff.page}`} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: order ? 32 : 130 }}>
        <header className="flex items-center px-4 pt-3 pb-3">
          <RoundButton aria-label="Back" onClick={onBack}><ChevronLeft size={22} /></RoundButton>
          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-[18px] leading-[1.3] font-medium">{order ? "Order approved" : `Order for ${stock.outlet}`}</h1>
            <p className="text-[13px] leading-[1.4] text-[#6f6f6f]">{order ? `${stock.outlet}, ${clock(order.at)}${sample ? "" : `, by ${stock.order?.by}`}` : `From ${sample ? "a sample count" : `${firstName(stock.by)}’s count`}, ${when(stock.at)}`}</p>
          </div>
          <span className="w-11 shrink-0" />
        </header>
        <div className="flex flex-col gap-3 px-4">
          {order && <Done>{email ? (email.ok ? `Approved and sent to ${vendor}` : "Approved, not sent") : "Approved"}</Done>}
          <section className={`${css.card} !pb-0`}>
            <div className="border-b border-[#ede7e2] pb-3">
              <p className="text-[13px] text-[#6f6f6f]">Order total</p>
              <p className="text-[34px] leading-tight font-medium tabular-nums" aria-live="polite">{total}</p>
              <p className="text-[14px] text-[#6f6f6f]">{items}{order ? "" : still ? `. ${still} below the minimum after delivery` : ". Nothing is below the minimum after delivery"}</p>
            </div>
            <Vendor name={vendor} detail={`${real?.arrives ? `Arrives ${dayText(real.arrives)}. ` : ""}By email${email || to ? `, ${email?.to ?? to}` : ""}`} />
          </section>
          <section className={staff.list}>
            {shown.map((l) => {
              const n = picked[l.line.key];
              const price = priceOf(l.line);
              const cost = price == null ? "No price" : money(price * n);
              if (order) return <div key={l.line.key} className="flex min-h-[60px] items-center gap-3 py-2.5"><Picture name={l.line.name} /><span className="flex min-w-0 flex-1 flex-col"><span className="text-[15px] font-medium">{l.line.name}</span><span className="text-[13px] text-[#6f6f6f]">{packText(l, n)}</span></span><span className="text-[15px] tabular-nums">{cost}</span></div>;
              return (
                <div key={l.line.key} className="flex flex-col gap-2 py-3">
                  <div className="flex items-center gap-2.5">
                    <Picture name={l.line.name} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[15px] leading-[21px] font-medium">{l.line.name}</span>
                      <span className="text-[13px] leading-[18px] text-[#6f6f6f]">{l.line.grams ? `${amount(l.line, l.line.count!)} now, about ${amount(l.line, after(l, n))} after` : `${l.line.count} now, about ${after(l, n)} after`}</span>
                    </span>
                    <RoundButton aria-label={`Less ${l.line.name.toLowerCase()}`} disabled={!n} onClick={() => change(l, -1)}><Minus size={18} /></RoundButton>
                    <span className="min-w-[48px] text-center text-[15px]" aria-live="polite">{casesText(l, n)}</span>
                    <RoundButton aria-label={`More ${l.line.name.toLowerCase()}`} onClick={() => change(l, 1)}><Plus size={18} /></RoundButton>
                  </div>
                  <div className="flex flex-col gap-2 pl-[42px]">
                    <Level l={l} n={n} />
                    <p className="text-[13px] leading-[18px] text-[#6f6f6f]">{whyText(l)}</p>
                    <p className="flex items-center justify-between gap-2 text-[13px] text-[#6f6f6f]"><span>{l.each > 1 ? `Case of ${l.each}` : `1 ${l.line.unit}`}{price != null && `, ${money(price)} each`}</span><span className="text-[15px] font-medium text-[#1f1c1a] tabular-nums">{cost}</span></p>
                  </div>
                </div>
              );
            })}
          </section>
          {!order && shown.length < all.length && <Button kind="glass" onClick={() => setSheet("add")}><Plus size={18} aria-hidden />Add an item</Button>}
          {!!stock.notes.length && <Card title="Notes from staff">{stock.notes.map((n) => <p key={n} className="py-3 text-[15px]">{n}</p>)}</Card>}
          {order && sent && <Card title="Message"><Words m={sent} /></Card>}
          {order && <p className="px-4 text-center text-[14px] text-[#6f6f6f]">{note}{said && ` ${said}`}</p>}
          {order && email?.ok === false && <Button kind="orange" disabled={saving} onClick={() => void yes()}>{saving ? "Sending" : "Send the email again"}</Button>}
          {order && problem && <Notice title={problem} />}
        </div>
      </div>
      {!order && (
        <div className={`${staff.over} flex gap-2`} style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
          <Button kind="glass" onClick={() => (onSeen(), onBack())}>Not now</Button>
          <Button kind="orange" disabled={!chosen.length} onClick={() => (setProblem(""), setSoon(""), setSheet("review"))}>Approve {total}</Button>
        </div>
      )}
      {sheet === "add" && (
        <Sheet title="Add an item" onClose={() => setSheet(null)}>
          <div className={css.rows}>{all.filter((l) => !(l.line.key in cases)).map((l) => <Row key={l.line.key} title={l.line.name} detail={`${amount(l.line, l.line.count!)} now`} onClick={() => (change(l, 1), setSheet(null))} />)}</div>
        </Sheet>
      )}
      {sheet === "edit" && <EditMessage key="edit" m={message} onClose={() => setSheet("review")} onSave={(m) => (setEdited(m), setRedone(false), setSheet("review"))} />}
      {sheet === "review" && (
        <Sheet key="review" title="Review Order" detail={`Check it before it goes to ${vendor}.`} onClose={() => setSheet(null)}>
          <label className={`${css.card} relative flex flex-col gap-0.5 !py-2.5`}>
            <span className="text-[13px] text-[#6f6f6f]">Vendor</span>
            <select value={vendor} disabled={saving} onChange={(e) => (setPick(e.target.value), rewrite())} className="w-full appearance-none bg-transparent text-[16px] font-medium">{[...new Set([vendor, ...VENDORS, ...list.map((v) => v.name)])].map((v) => <option key={v}>{v}</option>)}</select>
            <ChevronDown size={20} aria-hidden className="pointer-events-none absolute right-4 top-6" />
            {to && <span className="text-[13px] text-[#6f6f6f] [overflow-wrap:anywhere]">{to}</span>}
          </label>
          <section className={`${css.card} flex flex-col gap-2 !pt-2.5 !pb-3.5`}>
            <p className="text-[13px] text-[#6f6f6f]">Send by</p>
            <div className="flex gap-2">
              {CHANNELS.map(([label, icon, color]) => (
                <button key={icon} type="button" aria-pressed={icon === "email"} onClick={() => setSoon(icon === "email" ? "" : label)} className={`flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-[12px] border text-[13px] font-medium ${icon === "email" ? "border-[#f5660a] bg-[#fef0e6]" : "border-[#e9e3de] bg-white"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={asset(`/phone/channel-${icon}.svg`)} alt="" width={24} height={24} className="rounded-[6px]" style={{ background: color || undefined }} />
                  {label}
                </button>
              ))}
            </div>
            <p role="status" className="text-[13px] text-[#6f6f6f] empty:hidden">{soon && `${soon}: ${NEXT.charAt(0).toLowerCase()}${NEXT.slice(1)}. This order goes by email.`}</p>
          </section>
          <section className={`${css.card} !pt-2`}>
            <div className="flex items-center justify-between border-b border-[#e9e5e2] pb-2"><h3 className="text-[18px] font-medium">Message</h3><RoundButton aria-label="Edit the message" onClick={() => setSheet("edit")}><SquarePen size={20} /></RoundButton></div>
            <div className={css.rows}><Words m={message} /></div>
          </section>
          {redone && <Muted>You changed the order, so I wrote the message again.</Muted>}
          {problem && <Notice title={problem} />}
          <div className="flex gap-2">
            <Button kind="glass" disabled={saving} onClick={() => setSheet(null)}>Back to order</Button>
            <Button kind="orange" disabled={saving || vendors === null} onClick={() => void yes()}>{vendors === null ? "One moment" : saving ? (to ? "Sending" : "Saving") : to ? "Confirm and send" : "Confirm"}</Button>
          </div>
          <p className="text-center text-[14px] text-[#6f6f6f]">{sample ? "Practice. No email is sent." : vendors === null ? `Looking up ${vendor}’s email.` : to ? `It’s emailed to ${to} from the restaurant’s Gmail.` : vendors === "" ? `If ${vendor}’s email is saved, the order is emailed there.` : vendors.sending ? `${vendor} has no email yet, so this only saves your approval.` : "Gmail isn’t connected, so this only saves your approval."}</p>
        </Sheet>
      )}
    </>
  );
}
