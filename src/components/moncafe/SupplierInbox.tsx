"use client";
// The supplier's side of a customer demo: SJ Distributor's mail. An order a manager approves on the phone arrives here by
// itself, with the approved items and amounts. Laid out like the owner's demo inbox (mvp3/DemoInbox): a generic webmail
// look, no real mail product. No email is sent, so it's marked as a demo. The other emails are filler.
import { ArrowLeft, Inbox, Mail, Send, Star, File } from "lucide-react";
import { useState } from "react";
import { supplierEmails, type SupplierEmail } from "@/lib/moncafe/supplierEmail";
import { cn } from "@/lib/utils";
import { useStock } from "./useStock";

const SUPPLIER = "SJ Distributor";
const RESTAURANT = "Mon’ Cafe";
const FILLER = [
  { from: "Warehouse", subject: "Tomorrow’s loading times", snippet: "Trucks 1 and 2 load at 4:30 AM, truck 3 at 5:15 AM.", at: "Yesterday" },
  { from: "Accounts", subject: "Statements are ready", snippet: "This month’s customer statements are ready to check.", at: "Yesterday" },
  { from: "Fleet service", subject: "Truck 2 is due for service", snippet: "The next free slot is Tuesday morning.", at: "Mon" },
];

const time = (iso: string) => {
  const t = new Date(iso);
  return t.toDateString() === new Date().toDateString() ? t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : t.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const row = "flex min-h-12 w-full items-center gap-3 border-b border-[#f1f3f4] px-4 text-left text-[14px]";

function Row({ from, subject, snippet, at, unread }: { from: string; subject: string; snippet: string; at: string; unread?: boolean }) {
  const strong = unread ? "font-bold text-[#1f1f1f]" : "text-[#444746]";
  return (
    <>
      <Star aria-hidden className="size-[18px] shrink-0 text-[#c4c7c5]" />
      <span className={cn("w-[160px] shrink-0 truncate max-sm:w-[90px]", strong)}>{from}</span>
      <span className="min-w-0 flex-1 truncate">
        <span className={strong}>{subject}</span>
        <span className="text-[#5f6368]"> – {snippet}</span>
      </span>
      <span className={cn("shrink-0 text-right text-[12px]", unread ? "font-bold text-[#1f1f1f]" : "text-[#5f6368]")}>{at}</span>
    </>
  );
}

function Open({ m, onBack }: { m: SupplierEmail; onBack: () => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex h-12 items-center px-2">
        <button type="button" aria-label="Back to Inbox" onClick={onBack} className="grid size-10 place-items-center rounded-full text-[#444746] hover:bg-[#e8eaed]"><ArrowLeft className="size-5" /></button>
      </div>
      <article className="max-w-[760px] px-4 pb-10 sm:px-10">
        <h1 className="pb-5 text-[22px] text-[#1f1f1f]">{m.subject}</h1>
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-(--color-primary) text-[16px] font-medium text-white">M</span>
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-2 text-[14px]"><b className="font-semibold">{RESTAURANT}</b><span className="text-[12px] text-[#5f6368]">via KoreFi</span><span className="ml-auto text-[12px] text-[#5f6368]">{time(m.at)}</span></p>
            <p className="text-[12px] text-[#5f6368]">to {SUPPLIER}</p>
          </div>
        </div>
        {m.text ? <p className="mt-6 text-[15px] leading-6 [overflow-wrap:anywhere] whitespace-pre-line text-[#1f1f1f]">{m.text}</p> : <div className="mt-6 space-y-4 text-[15px] leading-6 text-[#1f1f1f]">
          <p>{m.hello}</p>
          <p>{m.intro}</p>
          <table className="w-full max-w-[520px] border-collapse">
            <thead><tr className="border-b border-[#dadce0] text-left text-[13px] text-[#5f6368]"><th className="py-2 font-medium">Item</th><th className="py-2 text-right font-medium">Order</th></tr></thead>
            <tbody>{m.lines.map((l) => <tr key={l.name} className="border-b border-[#f1f3f4]"><td className="py-2.5">{l.name}</td><td className="py-2.5 text-right font-medium">{l.amount}</td></tr>)}</tbody>
          </table>
          <p>{m.approved}</p>
          <p>{m.bye}</p>
          <p>Thank you,<br />{RESTAURANT}, {m.outlet}</p>
        </div>}
      </article>
    </div>
  );
}

export function SupplierInbox() {
  const { all, problem } = useStock(undefined, 3_000);
  const [openId, setOpenId] = useState<string | null>(null);
  const [read, setRead] = useState<string[]>([]);
  const mails = (all ?? []).flatMap((o) => (o.order ? supplierEmails(o.outlet, o.order, RESTAURANT) : [])).filter((m) => m.supplier === SUPPLIER).sort((a, b) => b.at.localeCompare(a.at));
  const open = mails.find((m) => m.id === openId);
  const unread = mails.filter((m) => !read.includes(m.id)).length;
  return (
    <div className="flex h-screen flex-col bg-[#f3f5f9] text-[#1f1f1f]">
      <header className="flex h-16 shrink-0 items-center gap-3 px-4">
        <span className="grid size-8 place-items-center rounded-medium bg-[#1f6feb] text-white"><Mail className="size-[18px]" aria-hidden /></span>
        <span className="text-[20px] text-[#444746]">Mail</span>
        <span className="rounded-full border border-[#dadce0] px-2 py-0.5 text-[12px] text-[#5f6368]">Preview</span>
        <span className="ml-auto truncate text-[14px] text-[#444746]">{SUPPLIER}</span>
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-[#0b7a5c] text-[14px] font-medium text-white">S</span>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Folders" className="hidden w-[220px] shrink-0 pr-4 md:block">
          <button type="button" aria-current="page" onClick={() => setOpenId(null)} className="flex h-9 w-full items-center gap-4 rounded-r-full bg-[#d3e3fd] pr-3 pl-6 text-left text-[14px] font-semibold text-[#001d35]"><Inbox className="size-[18px]" aria-hidden /><span className="flex-1">Inbox</span>{!!unread && <span className="text-[12px]">{unread}</span>}</button>
          {([["Sent", Send], ["Drafts", File]] as const).map(([l, Icon]) => <span key={l} className="flex h-9 items-center gap-4 pl-6 text-[14px]"><Icon className="size-[18px]" aria-hidden />{l}</span>)}
        </nav>
        <main className="mr-2 mb-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white max-md:mx-2">
          {problem && <p role="status" className="border-b border-[#f1f3f4] px-4 py-3 text-[14px] text-[#5f6368]">{problem}</p>}
          {open ? (
            <Open m={open} onBack={() => setOpenId(null)} />
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
              {mails.map((m) => (
                <li key={m.id}>
                  <button type="button" className={cn(row, "hover:bg-[#f6f8fc]")} onClick={() => (setOpenId(m.id), setRead((r) => [...r, m.id]))}>
                    <Row from={RESTAURANT} subject={m.subject} snippet={m.lines.map((l) => `${l.name}, ${l.amount}`).join("; ")} at={time(m.at)} unread={!read.includes(m.id)} />
                  </button>
                </li>
              ))}
              {FILLER.map((f) => <li key={f.subject} className={cn(row, "bg-[#f2f6fc]")}><Row {...f} /></li>)}
            </ul>
          )}
        </main>
      </div>
    </div>
  );
}
