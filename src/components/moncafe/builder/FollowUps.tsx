"use client";
// What the Schedule agent does once the schedule is out, drawn on the canvas as steps after "Send to Telegram":
// first "Invite staff" (the manager taps it; staff get nothing before), then a row per chain of messages, in the order
// they happen, grouped by stage. Each box is one message and says who gets it: Manager or Staff.
// The AI phone call is a dummy: nothing is dialled. They aren't steps of the flow (they run when someone replies or a time comes: lib/moncafe/server/cover), so they
// can't be moved; the ones the owner may do without have a switch (Settings' followUps, FOLLOW_UPS), and an Off box
// is greyed. Finding cover, swaps and days off answer someone's request, so they're always on.
// The Canvas places this at the last step's port; connectors are measured after layout.
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { mc, useMc } from "@/lib/moncafe/client";
import { FOLLOW_UPS, followUpOn, type FollowUpKey, type Knowledge } from "@/lib/moncafe/knowledge";
import { Toggle } from "./ui";

type Who = "manager" | "staff";
/** One message. `when`: what sets it off, above the box. */
type Msg = { who: Who; title: string; when: string; body?: string; key?: FollowUpKey };
/** A stage: rows of messages, each row one after another. */
const STAGES: { title: string; rows: Msg[][] }[] = [
  {
    title: "The week goes out",
    rows: [
      [
        { who: "staff", when: "Right away", title: "Their shifts for the week", body: "Each person answers Yes or No." },
        { who: "staff", when: "No answer", title: "A reminder", body: "A message, then an AI phone call.", key: "invite_reminders" },
        { who: "manager", when: "Still no answer", title: "Who hasn't replied", body: "With how to give their shifts to someone else." },
      ],
    ],
  },
  {
    title: "Each shift",
    rows: [
      [
        { who: "staff", when: "Before the shift", title: "A heads-up", body: "As many hours before as set in My restaurant. Early shifts get it the evening before.", key: "heads_up" },
        { who: "staff", when: "The first morning shift starts", title: "Opening checklist", body: "To whoever opens. They reply “done”, or what's left.", key: "opening_checklist" },
        { who: "manager", when: "10 minutes in, no clock-in", title: "Who's missing", body: "With who can cover, as below.", key: "late_ladder" },
        { who: "manager", when: "45 minutes in", title: "Checklist report", body: "What wasn't done, or that nobody confirmed it.", key: "opening_checklist" },
        { who: "staff", when: "Halfway through a long shift", title: "Meal break reminder", key: "meal_break" },
      ],
    ],
  },
  {
    title: "Someone can't work",
    rows: [
      [
        { who: "manager", when: "They say no, cancel, are sick or don't show", title: "Who can cover", body: "The manager taps a name. People with a second job or no hours left aren't offered." },
        { who: "staff", when: "The manager taps a name", title: "Asked to cover", body: "Yes fills the shift. No brings back the names that are left." },
        { who: "staff", when: "No reply in 15 minutes", title: "AI phone call", body: "The voice agent calls and asks if they can cover." },
        { who: "manager", when: "Still no answer", title: "Call them", body: "With their phone number." },
      ],
    ],
  },
  {
    title: "Any time",
    rows: [
      [
        { who: "staff", when: "Someone asks to swap a shift", title: "A colleague takes it" },
        { who: "manager", when: "A colleague said yes", title: "Approve the swap" },
      ],
      [{ who: "manager", when: "Someone asks for a day off", title: "Approve the day off" }],
      [{ who: "staff", when: "Someone asks a question", title: "The answer", body: "From the Staff guide in My restaurant, like recipes and how-tos.", key: "staff_answers" }],
      [{ who: "manager", when: "A monthly upkeep day", title: "What's due today", key: "upkeep" }],
    ],
  },
];

const WHO: Record<Who, { label: string; tag: string }> = {
  manager: { label: "Manager", tag: "bg-(--color-brand-lightest) text-(--color-text-primary)" },
  staff: { label: "Staff", tag: "bg-(--color-info-lightest) text-(--color-text-information)" },
};

export const WhoTag = ({ who }: { who: Who }) => <span className={cn("inline-flex h-5 w-[60px] shrink-0 items-center justify-center rounded-small text-label-sm font-medium", WHO[who].tag)}>{WHO[who].label}</span>;

/** From the last step to Invite staff, and from Invite staff to the rows. */
const GAP = 150;
const BOX = 264;

/** On/off for the follow-ups the owner can switch (null while Settings load, or for a box that's always on). */
type Switches = { on: (key: FollowUpKey) => boolean; set: (key: FollowUpKey, on: boolean) => void } | null;

function Box({ m, id, sw }: { m: Msg; id: string; sw?: Switches }) {
  const off = !!(m.key && sw && !sw.on(m.key));
  return (
    <div data-box={id} className={cn("shrink-0 transition-opacity", off && "opacity-50")} style={{ width: BOX }}>
      <p className="mb-1.5 h-5 truncate px-1 text-body-sm text-(--color-text-secondary)" title={m.when}>
        {m.when}
      </p>
      <div className="rounded-[16px] border border-(--color-border-default) bg-(--color-background-secondary) shadow-[0_1px_3px_rgb(0_0_0/0.06)]">
        <div data-port className={cn("flex items-center gap-2 px-3 py-3", m.body && "border-b border-(--color-border-default)")}>
          <WhoTag who={m.who} />
          <span className="min-w-0 flex-1 truncate text-body-md font-medium text-(--color-text-primary)">{m.title}</span>
          {m.key && sw && <Toggle on={!off} onChange={(v) => sw.set(m.key!, v)} label={`${FOLLOW_UPS[m.key]}: ${off ? "off" : "on"}`} />}
        </div>
        {m.body && <p className="px-3 py-2.5 text-body-sm text-(--color-text-secondary)">{m.body}</p>}
        {off && <p className="border-t border-(--color-border-default) px-3 py-2 text-body-sm font-medium text-(--color-text-secondary)">Off: not sent</p>}
      </div>
    </div>
  );
}

const INVITE: Msg = { who: "manager", when: "After the schedule message · when the manager is ready", title: "Invite staff", body: "The manager taps Invite staff in the schedule message. Staff get nothing before this." };

export function FollowUps() {
  const root = useRef<HTMLDivElement>(null);
  const k = useMc(() => mc.knowledge(), "follow-ups", "knowledge");
  const [error, setError] = useState<string | null>(null);
  const sw: Switches = k.data
    ? {
        on: (key) => followUpOn(k.data!, key),
        set: (key, on) => {
          const before = k.data!;
          k.setData({ ...before, followUps: { ...before.followUps, [key]: on } } as Knowledge);
          setError(null);
          mc.saveKnowledge({ followUps: { [key]: on } }).then(k.setData, (e: unknown) => (k.setData(before), setError(e instanceof Error ? e.message : String(e))));
        },
      }
    : null;
  const [lines, setLines] = useState<{ d: string; dashed?: boolean }[]>([]);
  const [lift, setLift] = useState(0);

  // Measure each box's port (its header's middle), in this layer's own units: the canvas is scaled.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const draw = () => {
      const r = el.getBoundingClientRect();
      const k = r.width / el.offsetWidth || 1;
      const port = (id: string) => {
        const box = el.querySelector<HTMLElement>(`[data-box="${id}"]`);
        const h = box?.querySelector<HTMLElement>("[data-port]");
        if (!box || !h) return null;
        const b = box.getBoundingClientRect();
        const p = h.getBoundingClientRect();
        return { l: (b.left - r.left) / k, r: (b.right - r.left) / k, y: (p.top + p.height / 2 - r.top) / k };
      };
      const invite = port("invite");
      if (!invite) return;
      // Lifted so Invite staff's port sits level with the last step's, where this layer starts.
      setLift(invite.y);
      const curve = (x1: number, y1: number, x2: number, y2: number) => {
        const c = Math.max(50, (x2 - x1) / 2);
        return `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`;
      };
      const next: { d: string; dashed?: boolean }[] = [{ d: `M 0 ${invite.y} L ${invite.l} ${invite.y}`, dashed: true }];
      STAGES.forEach((s, si) =>
        s.rows.forEach((row, ri) => {
          const first = port(`${si}-${ri}-0`);
          if (first) next.push({ d: curve(invite.r, invite.y, first.l, first.y) });
          for (let i = 1; i < row.length; i++) {
            const a = port(`${si}-${ri}-${i - 1}`);
            const b = port(`${si}-${ri}-${i}`);
            if (a && b) next.push({ d: curve(a.r, a.y, b.l, b.y) });
          }
        }),
      );
      setLines(next);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={root} className="relative flex items-start" style={{ paddingLeft: GAP, marginTop: -lift, gap: GAP }} aria-label="After the schedule is sent: what the managers and staff get">
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
        {lines.map((l, i) => (
          <path key={i} d={l.d} fill="none" stroke="var(--color-border-darker)" strokeWidth={2} strokeDasharray={l.dashed ? "4 6" : undefined} />
        ))}
      </svg>

      <div className="flex shrink-0 flex-col gap-3">
        <Box m={INVITE} id="invite" />
        <div className="rounded-large border border-dashed border-(--color-border-default) px-3 py-2.5 text-body-sm text-(--color-text-secondary)" style={{ width: BOX }}>
          <p className="font-medium text-(--color-text-primary)">Runs by itself after this</p>
          <p className="mt-1">On Telegram and WhatsApp, plus one AI phone call. Each box is one message; switch off the ones you don&apos;t want. Finding cover, swaps and days off are always on.</p>
          {error && <p className="mt-1.5 text-(--color-text-danger)">{error}</p>}
          <p className="mt-1.5 flex gap-2">
            <WhoTag who="manager" /> <WhoTag who="staff" />
          </p>
        </div>
      </div>

      <ol className="flex flex-col gap-10">
        {STAGES.map((s, si) => (
          <li key={s.title}>
            <p className="mb-3 inline-flex items-center gap-1.5 rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) px-2.5 py-0.5 text-body-sm font-medium whitespace-nowrap text-(--color-text-primary)">
              <span aria-hidden className="grid size-4 place-items-center rounded-circle bg-(--color-text-primary) text-[10px] text-(--color-text-inverse-primary)">
                {si + 1}
              </span>
              {s.title}
            </p>
            <div className="flex flex-col gap-6">
              {s.rows.map((row, ri) => (
                <ol key={ri} className="flex items-start" style={{ gap: 56 }}>
                  {row.map((m, i) => (
                    <li key={m.title}>
                      <Box m={m} id={`${si}-${ri}-${i}`} sw={sw} />
                    </li>
                  ))}
                </ol>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
