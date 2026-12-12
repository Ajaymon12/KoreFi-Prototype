"use client";
// Settings for Mon' Cafe: a section menu beside the open section (after Klaviyo, Plain and Unify on Mobbin). For now
// every section is what the agents know about the restaurant (lib/moncafe/knowledge). A new setting is a new entry in
// GROUPS and its panel. Everything reads as rows; a row's pencil turns it into its form.
import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookOpen, ListChecks, Pencil, Store, Users, type LucideIcon } from "lucide-react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useAccount } from "@/components/mvp3/AccountSwitcher";
import { card } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { Toast } from "@/components/ui/Toast";
import { mc, useMc } from "@/lib/moncafe/client";
import { FIELD_MAX, LIMIT_KEYS, LIMITS, NOTE_MAX, NOTES, ROLE_IDS, ROLES, SHIFT_KEYS, SHIFTS, type Knowledge, type Limits, type Manager, type NoteKey, type OutletInfo, type Pay, type ShiftNeeds } from "@/lib/moncafe/knowledge";
import { cn } from "@/lib/utils";
import { TIMEZONES, tzOr } from "@/lib/moncafe/time";
import { SetupNotice } from "./parts";

type SectionId = "restaurant" | "guide" | "outlets" | "team";
type Save = (patch: Partial<Knowledge>) => Promise<void>;
type PanelProps = { data: Knowledge; save: Save };

const GROUPS: { label: string; sections: { id: SectionId; label: string; Icon: LucideIcon; Panel: (p: PanelProps) => React.ReactNode }[] }[] = [
  {
    label: "Knowledge base",
    sections: [
      { id: "restaurant", label: "Restaurant", Icon: BookOpen, Panel: RestaurantPanel },
      { id: "guide", label: "Staff guide", Icon: ListChecks, Panel: GuidePanel },
      { id: "outlets", label: "Outlets", Icon: Store, Panel: OutletsPanel },
      { id: "team", label: "Team", Icon: Users, Panel: TeamPanel },
    ],
  },
];
const SECTIONS = GROUPS.flatMap((g) => g.sections);

export function MonCafeSettings() {
  const { data, error, setData } = useMc(() => mc.knowledge());
  const asked = useSearchParams().get("section");
  const open = SECTIONS.find((s) => s.id === asked) ?? SECTIONS[0];
  const [toast, setToast] = useState<string | null>(null);
  const dismiss = useCallback(() => setToast(null), []);
  const save: Save = async (patch) => {
    setData(await mc.saveKnowledge(patch));
    setToast("Saved");
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Beside the section on a wide window, a row above it otherwise */}
        <nav aria-label="Settings" className="flex shrink-0 gap-1 overflow-x-auto border-b border-(--color-border-default) px-3 py-2 lg:w-56 lg:flex-col lg:gap-5 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:py-4">
          {GROUPS.map((g) => (
            <div key={g.label} role="group" aria-label={g.label} className="flex gap-1 lg:flex-col">
              <p aria-hidden className="px-2.5 pb-1 text-label-sm text-(--color-text-secondary) max-lg:hidden">
                {g.label}
              </p>
              {g.sections.map(({ id, label, Icon }) => (
                <Link
                  key={id}
                  href={`/settings?section=${id}`}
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
          <div className="mx-auto w-full max-w-[768px] px-4 pt-6 pb-14 sm:px-8 lg:pt-10">
            {error && <SetupNotice error={error.message} />}
            {!data && !error && <Skeleton width="100%" height={320} />}
            {/* Sections stay mounted, so moving between them keeps unsaved text. */}
            {data &&
              SECTIONS.map(({ id, label, Panel }) => (
                <section key={id} aria-labelledby={`settings-${id}`} hidden={id !== open.id}>
                  <h2 id={`settings-${id}`} className="mb-5 text-page-title font-medium text-(--color-text-primary)">
                    {label}
                  </h2>
                  <Panel data={data} save={save} />
                </section>
              ))}
          </div>
        </div>
      </div>
      <Toast message={toast} onDismiss={dismiss} />
    </>
  );
}

// ───────────────────────── Sections ─────────────────────────

function RestaurantPanel({ data, save }: PanelProps) {
  const { account } = useAccount();
  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small local logo */}
        <img src={account.logo} alt="" className="size-12 rounded-medium" />
        <div>
          <p className="text-subtitle-md font-medium text-(--color-text-primary)">{account.name}</p>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">
            {data.outlets.length} outlets, {data.managers.length} managers
          </p>
        </div>
      </div>
      <div className="mb-6 max-w-sm">
        {/* Saves on pick: every agent's "8 AM" is 8 AM here. */}
        <Selector label="Time zone" width="100%" value={tzOr(data.timezone)} onChange={(timezone) => void save({ timezone })} options={TIMEZONES.map((t) => ({ value: t.value, label: t.label }))} />
        <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">Agents that run at set times use this, so “8 AM” is 8 AM at your restaurant.</p>
      </div>
      <Notes keys={["about", "menu", "suppliers", "stockItems", "usage", "bigOrders"]} data={data} save={save} />
    </>
  );
}

function GuidePanel({ data, save }: PanelProps) {
  return <Notes keys={["recipes", "howTo", "opening", "upkeep"]} data={data} save={save} />;
}

function OutletsPanel({ data, save }: PanelProps) {
  return (
    <ul className={rows}>
      {data.outlets.map((o) => {
        const manager = data.managers.find((m) => m.id === o.managerId);
        return (
          <EditRow<OutletInfo>
            key={o.name}
            name={o.name}
            value={o}
            save={(next) => save({ outlets: data.outlets.map((x) => (x.name === o.name ? next : x)) })}
            fields={(d, set) => (
              <div className="grid gap-4 sm:grid-cols-3">
                <TextInput label="Weekdays" width="100%" hasAutoFocus value={d.weekdays} onChange={(v) => set({ ...d, weekdays: v.slice(0, FIELD_MAX) })} />
                <TextInput label="Weekends" width="100%" value={d.weekends} onChange={(v) => set({ ...d, weekends: v.slice(0, FIELD_MAX) })} />
                <Selector label="Manager" width="100%" value={d.managerId} onChange={(managerId) => set({ ...d, managerId })} options={data.managers.map((m) => ({ value: m.id, label: m.name }))} />
              </div>
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <p className="text-body-md font-medium text-(--color-text-primary)">{o.name}</p>
                <p className="flex flex-wrap gap-x-4 text-body-md text-(--color-text-secondary)">
                  <span>Weekdays {o.weekdays || "not set"}</span> <span>Weekends {o.weekends || "not set"}</span>
                </p>
              </div>
              {manager && (
                <div className="flex w-36 items-center gap-2 text-body-md text-(--color-text-primary)">
                  <Avatar size="sm" name={manager.name} alt="" tooltip={false} />
                  <span className="truncate">{manager.name}</span>
                </div>
              )}
            </div>
          </EditRow>
        );
      })}
    </ul>
  );
}

function TeamPanel({ data, save }: PanelProps) {
  return (
    <div className="space-y-8">
      <div>
        <h3 className={heading}>Your judgment</h3>
        <p className="mb-3 text-body-md text-(--color-text-secondary)">How you&apos;d brief a new assistant manager. When a shift needs cover, the agent asks people in this order, and tells you which note it followed. Staff never see these notes.</p>
        <Notes keys={["team"]} data={data} save={save} />
      </div>
      <div>
        <h3 className={heading}>Managers</h3>
        <ul className={rows}>
          {data.managers.map((m) => (
            <EditRow<Manager>
              key={m.id}
              name={m.name}
              value={m}
              save={(next) => save({ managers: data.managers.map((x) => (x.id === m.id ? next : x)) })}
              fields={(d, set) => (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextInput label="Name" width="100%" hasAutoFocus value={d.name} onChange={(v) => set({ ...d, name: v.slice(0, FIELD_MAX) })} />
                  <TextInput label="Works" width="100%" value={d.works} onChange={(v) => set({ ...d, works: v.slice(0, FIELD_MAX) })} />
                </div>
              )}
            >
              <div className="flex items-start gap-3">
                <Avatar size="md" name={m.name} alt="" tooltip={false} />
                <div className="min-w-0">
                  <p className="text-body-md font-medium text-(--color-text-primary)">
                    {m.name} {m.works && <span className="ml-1 font-normal text-(--color-text-secondary)">{m.works}</span>}
                  </p>
                  <p className="text-body-md text-(--color-text-secondary)">
                    {data.outlets
                      .filter((o) => o.managerId === m.id)
                      .map((o) => o.name)
                      .join(", ") || "No outlets"}
                  </p>
                </div>
              </div>
            </EditRow>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={heading}>Shifts</h3>
        <Shifts data={data} save={save} />
      </div>
    </div>
  );
}

/** What the Schedule agent builds from: staff per shift, pay and the rules it keeps. */
function Shifts({ data, save }: PanelProps) {
  const { shifts, pay, limits } = data;
  return (
    <ul className={rows}>
      <EditRow<ShiftNeeds>
        name="Staff per shift"
        value={shifts}
        save={(next) => save({ shifts: next })}
        fields={(d, set) => (
          <div className="space-y-4">
            <TextInput label="Changeover" width={160} hasAutoFocus value={d.changeover} onChange={(v) => set({ ...d, changeover: v.slice(0, FIELD_MAX) })} />
            {SHIFT_KEYS.map((k) => (
              <fieldset key={k}>
                <legend className="mb-2 text-body-md text-(--color-text-primary)">{SHIFTS[k]}</legend>
                <div className="grid grid-cols-3 gap-4">
                  {ROLE_IDS.map((r) => (
                    <NumberInput key={r} label={ROLES[r]} width="100%" isIntegerOnly isWheelEnabled={false} min={0} max={20} value={d.needs[k][r]} onChange={(v) => set({ ...d, needs: { ...d.needs, [k]: { ...d.needs[k], [r]: v } } })} />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        )}
      >
        <Detail label="Staff per shift">
          {SHIFT_KEYS.map((k) => (
            <span key={k} className="block">
              {SHIFTS[k].replace("changeover", shifts.changeover)}:{" "}
              {ROLE_IDS.filter((r) => shifts.needs[k][r])
                .map((r) => `${shifts.needs[k][r]} ${ROLES[r].toLowerCase()}${shifts.needs[k][r] > 1 && r !== "kitchen" ? "s" : ""}`)
                .join(", ") || "no one"}
            </span>
          ))}
        </Detail>
      </EditRow>
      <EditRow<Pay>
        name="Pay per hour"
        value={pay}
        save={(next) => save({ pay: next })}
        fields={(d, set) => (
          <div className="grid grid-cols-3 gap-4">
            {ROLE_IDS.map((r, i) => (
              <NumberInput key={r} label={ROLES[r]} width="100%" hasAutoFocus={i === 0} isWheelEnabled={false} min={1} max={200} step={0.5} value={d[r]} onChange={(v) => set({ ...d, [r]: v })} />
            ))}
          </div>
        )}
      >
        <Detail label="Pay per hour">{ROLE_IDS.map((r) => `${ROLES[r]} $${pay[r].toFixed(2)}`).join(", ")}</Detail>
      </EditRow>
      <EditRow<Limits>
        name="Rules"
        value={limits}
        save={(next) => save({ limits: next })}
        fields={(d, set) => (
          <div className="grid gap-4 sm:grid-cols-2">
            {LIMIT_KEYS.map((k, i) => (
              <NumberInput key={k} label={LIMITS[k].label} width="100%" hasAutoFocus={i === 0} isWheelEnabled={false} min={LIMITS[k].min} max={LIMITS[k].max} value={d[k]} onChange={(v) => set({ ...d, [k]: v })} />
            ))}
          </div>
        )}
      >
        <Detail label="Rules">
          <span className="block">
            At most {limits.maxHours} hours and {limits.maxDays} days a week
          </span>
          <span className="block">{limits.minRest} hours off between shifts</span>
          <span className="block">
            {limits.breakMinutes}-minute meal break on shifts of {limits.breakAfter} hours or longer
            {limits.breakPremiumHours ? `; a missed one costs ${limits.breakPremiumHours === 1 ? "an hour's" : `${limits.breakPremiumHours} hours'`} pay` : ""}
          </span>
          <span className="block">{limits.remindBefore ? `Shift reminder ${limits.remindBefore} hours before, or the evening before for early shifts` : "No shift reminders"}</span>
        </Detail>
      </EditRow>
    </ul>
  );
}

// ───────────────────────── Parts ─────────────────────────

const rows = cn(card, "divide-y divide-(--color-border-default)");
const heading = "mb-3 text-subtitle-md font-medium text-(--color-text-primary)";

/** A label beside what's saved for it. */
const Detail = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid gap-x-6 gap-y-1 sm:grid-cols-[128px_1fr]">
    <p className="text-body-md font-medium text-(--color-text-primary)">{label}</p>
    <p className="text-body-md break-words whitespace-pre-line text-(--color-text-secondary)">{children}</p>
  </div>
);

function Notes({ keys, data, save }: PanelProps & { keys: NoteKey[] }) {
  return (
    <ul className={rows}>
      {keys.map((k) => (
        <EditRow<string>
          key={k}
          name={NOTES[k]}
          value={data[k]}
          save={(next) => save({ [k]: next })}
          fields={(d, set) => <TextArea label={NOTES[k]} width="100%" rows={5} hasAutoFocus htmlMaxLength={NOTE_MAX} value={d} onChange={set} />}
        >
          <Detail label={NOTES[k]}>{data[k].trim() || "Not added yet"}</Detail>
        </EditRow>
      ))}
    </ul>
  );
}

/** One row: what's saved, with a pencil that swaps it for its form. */
function EditRow<T>({ name, value, save, fields, children }: { name: string; value: T; save: (next: T) => Promise<void>; fields: (draft: T, set: (next: T) => void) => React.ReactNode; children: React.ReactNode }) {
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
        <IconButton size="sm" variant="ghost" label={`Edit ${name}`} icon={<Pencil aria-hidden className="size-3.5 text-(--color-text-secondary)" />} onClick={() => setDraft({ value })} />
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
          <Button size="sm" variant="ghost" label="Cancel" isDisabled={busy} onClick={close} />
          <Button size="sm" type="submit" variant="primary" label="Save" isLoading={busy} />
        </div>
      </form>
    </li>
  );
}
