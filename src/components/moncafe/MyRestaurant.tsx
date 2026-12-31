"use client";
// My restaurant (Mon' Cafe): what the agents work from, by the part of the business it's about. It's the knowledge
// base (lib/moncafe/knowledge) plus the P&L's costs. What's about the owner and their account is in Settings
// (AccountSettings). Each section says which agents use it.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListChecks, Package, Plus, Store, Truck, Users, Utensils, Wallet } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/shadcn/toggle-group";
import { Initials, NumberInput, PickOne, TextArea, TextInput } from "@/components/mvp3/controls";
import { useAccount } from "@/components/mvp3/AccountSwitcher";
import { Toast } from "@/components/ui/Toast";
import { saveCostSettings, settingText } from "@/lib/finance/costSettings";
import { mc, useMc, type CostsView } from "@/lib/moncafe/client";
import { FIELD_MAX, LIMIT_KEYS, LIMITS, noteMax, NOTES, ROLE_IDS, ROLES, SHIFT_KEYS, SHIFTS, type Knowledge, type Limits, type Manager, type NoteKey, type OutletInfo, type Pay, type ShiftNeeds } from "@/lib/moncafe/knowledge";
import { DEFAULT_DELIVERY, deliveryText, MAX_NOTICE, WEEKDAYS } from "@/lib/moncafe/delivery";
import { money } from "@/lib/moncafe/orderMessage";
import { allows } from "@/lib/moncafe/people";
import type { Vendor } from "@/lib/moncafe/vendors";
import { useMenuSection } from "./MenuSection";
import { useStockSection } from "./StockSection";
import { SetupNotice } from "./parts";
import { Detail, EditRow, heading, rows, SectionPage } from "./SectionPage";

type Save = (patch: Partial<Knowledge>) => Promise<void>;
type PanelProps = { data: Knowledge; save: Save };

export function MyRestaurant() {
  const { account } = useAccount();
  const router = useRouter();
  const mine = account.id === "moncafe";
  // Only Mon' Cafe runs the real agents; the demo accounts have nothing here.
  useEffect(() => {
    if (!mine) router.replace("/settings");
  }, [mine, router]);
  return mine ? <Page /> : null;
}

function Page() {
  const { data, error, setData } = useMc(() => mc.knowledge(), "", "knowledge");
  const [toast, setToast] = useState<string | null>(null);
  const dismiss = useCallback(() => setToast(null), []);
  const menu = useMenuSection(setToast);
  const stock = useStockSection(setToast, data?.outlets.map((o) => o.name) ?? []);
  const save: Save = async (patch) => {
    setData(await mc.saveKnowledge(patch));
    setToast("Saved");
  };
  const body = (Panel: (p: PanelProps) => React.ReactNode) => (error ? <SetupNotice error={error.message} /> : data ? <Panel data={data} save={save} /> : <Skeleton className="h-80 w-full" />);
  return (
    <SectionPage
      title="My restaurant"
      path="/restaurant"
      keepMounted
      groups={[
        {
          sections: [
            { id: "outlets", label: "Outlets", Icon: Store, about: "What you do, and each outlet's hours and manager. Used by every agent.", content: body(OutletsPanel) },
            { id: "team", label: "Team and shifts", Icon: Users, about: "Who manages, how many people each shift needs, pay and rules. Used by the Schedule and Labor agents.", content: body(TeamPanel) },
            { id: "menu", label: "Menu", Icon: Utensils, about: "What you sell and what goes into it, so KoreFi knows how much stock each sale uses.", wide: true, ...menu },
            { id: "stock", label: "Stock", Icon: Package, about: "What you count, when it’s low and who you order it from.", wide: true, action: stock.action, content: <>{stock.content}<div className="mt-10 max-w-[704px]">{body(AgentStockNotes)}</div></> },
            { id: "vendors", label: "Suppliers", Icon: Truck, about: "Who you order from, where orders are emailed, when they deliver, and what each item costs. Managers pick from this list when they approve an order in the phone app.", content: <><VendorsPanel onSaved={() => setToast("Saved")} /><div className="mt-8">{body(SupplierNotes)}</div></> },
            { id: "guide", label: "Staff guide", Icon: ListChecks, about: "How things are done. The Schedule agent answers staff questions from it, and sends the opening checklist and upkeep reminders.", content: body(GuidePanel) },
            { id: "costs", label: "Costs", Icon: Wallet, about: "What the P&L takes off your sales. Used by the Daily P&L agent and the P&L page.", content: <CostsPanel onSaved={() => setToast("Saved")} /> },
          ],
        },
      ]}
    >
      <Toast message={toast} onDismiss={dismiss} />
    </SectionPage>
  );
}

// ───────────────────────── Sections ─────────────────────────

function OutletsPanel({ data, save }: PanelProps) {
  return (
    <div className="space-y-8">
      <Notes keys={["about"]} data={data} save={save} />
      <div>
        <h3 className={heading}>{data.outlets.length} outlets</h3>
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
                    <TextInput label="Weekdays" autoFocus value={d.weekdays} onChange={(v) => set({ ...d, weekdays: v.slice(0, FIELD_MAX) })} />
                    <TextInput label="Weekends" value={d.weekends} onChange={(v) => set({ ...d, weekends: v.slice(0, FIELD_MAX) })} />
                    <PickOne label="Manager" value={d.managerId} onChange={(managerId) => set({ ...d, managerId })} options={data.managers.map((m) => ({ value: m.id, label: m.name }))} />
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
                      <Initials size="sm" name={manager.name} />
                      <span className="truncate">{manager.name}</span>
                    </div>
                  )}
                </div>
              </EditRow>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** What the Inventory agent and the phone count read today. The list above doesn't change them yet, and says so. */
function AgentStockNotes({ data, save }: PanelProps) {
  return (
    <div className="space-y-8">
      <div>
        <h3 className={heading}>What the Inventory agent uses today</h3>
        <p className="-mt-1 mb-3 text-body-md text-(--color-text-secondary)">It still counts and orders from these notes. Changes to the list above don’t reach it yet.</p>
        <Notes keys={["stockItems", "usage", "orderList"]} data={data} save={save} />
      </div>
      <div>
        <h3 className={heading}>Coming up</h3>
        <Notes keys={["bigOrders"]} data={data} save={save} />
      </div>
    </div>
  );
}

const SupplierNotes = ({ data, save }: PanelProps) => <Notes keys={["suppliers"]} data={data} save={save} />;

function NewVendor({ onAdded, onClose }: { onAdded: () => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await mc.addVendor({ name, email });
      onAdded();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <li className="p-4">
      <form aria-label="Add a supplier" onSubmit={add}>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Name" autoFocus autoComplete="off" maxLength={60} required value={name} onChange={setName} />
          <TextInput label="Email for orders" type="email" autoComplete="off" spellCheck={false} placeholder="orders@vendor.com" value={email} onChange={setEmail} />
        </div>
        {error && <p role="alert" className="mt-3 text-body-md text-(--color-text-danger)">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={busy}>Add</Button>
        </div>
      </form>
    </li>
  );
}

function VendorsPanel({ onSaved }: { onSaved: () => void }) {
  const { data, error, setData, reload } = useMc(() => mc.vendors());
  const me = useMc(() => mc.me()).data;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const remove = async (name: string) => {
    setRemoving(null);
    setProblem("");
    try {
      await mc.removeVendor(name);
      reload();
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  if (error) return <SetupNotice error={error.message} />;
  if (!data || !me) return <Skeleton className="h-80 w-full" />;
  const admin = allows(me, "admin");
  const save = async (v: Vendor) => {
    const next = { ...v, email: v.email.trim(), checked: true };
    await mc.saveVendor({ name: next.name, email: next.email, prices: Object.fromEntries(next.items.map((i) => [i.name, i.price])), ...(next.delivery && { delivery: next.delivery }) });
    setData({ ...data, vendors: data.vendors.map((x) => (x.name === v.name ? next : x)) });
    onSaved();
  };
  const shown = (v: Vendor) => (
    <>
      <p className="text-body-md font-medium text-(--color-text-primary)">{v.name}</p>
      <p className="text-body-md [overflow-wrap:anywhere] text-(--color-text-secondary)">{v.email || "No email yet, so orders aren’t emailed"}</p>
      <p className="text-body-md text-(--color-text-secondary)">{deliveryText(v.delivery ?? DEFAULT_DELIVERY)}{v.delivery ? "" : ". KoreFi’s guess until you save the real days"}</p>
      <dl className="mt-3 max-w-[480px] text-body-md">
        {v.items.map((i) => (
          <div key={i.name} className="flex justify-between gap-4 py-1">
            <dt className="text-(--color-text-primary)">{i.name} <span className="text-(--color-text-secondary)">per {i.per}</span></dt>
            <dd className="text-(--color-text-primary) tabular-nums">{money(i.price)}</dd>
          </div>
        ))}
      </dl>
      {!v.checked && <p className="mt-3 text-body-sm text-(--color-text-secondary)">These are starting prices, not {v.name}’s own. Put in the real ones.</p>}
    </>
  );
  return (
    <>
      <ul className={rows}>
        {data.vendors.map((v) =>
          admin ? (
            <EditRow<Vendor>
              key={v.name}
              name={v.name}
              value={v}
              save={save}
              onRemove={v.usual ? undefined : () => setRemoving(v.name)}
              fields={(d, set) => (
                <div className="space-y-4">
                  <TextInput label="Email for orders" type="email" autoFocus autoComplete="off" spellCheck={false} placeholder="orders@vendor.com" value={d.email} onChange={(email) => set({ ...d, email })} />
                  <fieldset>
                    <legend className="mb-2 text-body-md text-(--color-text-primary)">Delivery days</legend>
                    <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1} aria-label="Delivery days" className="flex-wrap" value={(d.delivery ?? DEFAULT_DELIVERY).days.map(String)} onValueChange={(days) => set({ ...d, delivery: { ...(d.delivery ?? DEFAULT_DELIVERY), days: days.map(Number).sort() } })}>
                      {[1, 2, 3, 4, 5, 6, 0].map((n) => <ToggleGroupItem key={n} value={String(n)}>{WEEKDAYS[n]}</ToggleGroupItem>)}
                    </ToggleGroup>
                    <p className="mt-2 text-body-sm text-(--color-text-secondary)">Pick none if they deliver any day. Suggested orders cover what’s used until the delivery.</p>
                    <NumberInput className="mt-4" width={280} label="Days from ordering to delivery, at least" integer min={0} max={MAX_NOTICE} value={(d.delivery ?? DEFAULT_DELIVERY).notice} onChange={(notice) => set({ ...d, delivery: { ...(d.delivery ?? DEFAULT_DELIVERY), notice } })} />
                  </fieldset>
                  <fieldset>
                    <legend className="mb-2 text-body-md text-(--color-text-primary)">Prices in dollars</legend>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {d.items.map((i) => (
                        <NumberInput key={i.name} label={`${i.name}, per ${i.per}`} min={0} max={100_000} step={0.5} value={i.price} onChange={(price) => set({ ...d, items: d.items.map((x) => (x.name === i.name ? { ...x, price } : x)) })} />
                      ))}
                    </div>
                  </fieldset>
                </div>
              )}
            >
              {shown(v)}
            </EditRow>
          ) : (
            <li key={v.name} className="px-4 py-3.5">{shown(v)}</li>
          ),
        )}
        {adding && <NewVendor onClose={() => setAdding(false)} onAdded={() => (setAdding(false), reload(), onSaved())} />}
      </ul>
      {problem && <p role="alert" className="mt-3 text-body-md text-(--color-text-danger)">{problem}</p>}
      {admin && !adding && <Button variant="outline" className="mt-4" onClick={() => setAdding(true)}><Plus aria-hidden />Add a supplier</Button>}
      {removing && (
        <AlertDialog open onOpenChange={(v) => !v && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{`Remove ${removing}?`}</AlertDialogTitle>
              <AlertDialogDescription>Its email and prices are deleted, and managers can’t pick it any more. Orders already approved stay as they are.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void remove(removing)}>Remove</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {!data.sending && <p className="mt-3 text-body-sm text-(--color-text-secondary)">Orders are emailed once Gmail is connected, in <Link href="/integrations?app=gmail" className="text-(--color-text-primary) underline underline-offset-2">Integrations</Link>.</p>}
    </>
  );
}

function GuidePanel({ data, save }: PanelProps) {
  return <Notes keys={["recipes", "howTo", "opening", "upkeep"]} data={data} save={save} />;
}

/** The Daily P&L agent's food and staff cost, the same ones the P&L page and Telegram set. */
function CostsPanel({ onSaved }: { onSaved: () => void }) {
  const { data, error, setData } = useMc(() => mc.costs(), "", "costs");
  if (error) return <SetupNotice error={error.message} />;
  if (!data) return <Skeleton className="h-30 w-full" />;
  const save = async (patch: Partial<CostsView>) => {
    const next = await mc.saveCosts({ ...data, ...patch });
    setData(next);
    // The P&L page keeps its own copy in the browser.
    saveCostSettings("all", next);
    onSaved();
  };
  return (
    <>
      <ul className={rows}>
        <EditRow<CostsView["food"]>
          name="Food and drink"
          value={data.food}
          save={(food) => save({ food })}
          fields={(d, set) => <NumberInput label="% of sales" width={160} autoFocus min={1} max={99} value={d.value} onChange={(value) => set({ ...d, value })} />}
        >
          <Detail label="Food and drink">{settingText(data.food)}</Detail>
        </EditRow>
        <EditRow<CostsView["staff"]>
          name="Staff"
          value={data.staff}
          save={(staff) => save({ staff })}
          fields={(d, set) => (
            <div className="flex flex-wrap gap-4">
              <PickOne
                label="Worked out as"
                width={240}
                value={d.mode}
                // An amount makes no sense as a percentage, so a new way starts from its own typical value.
                onChange={(mode) => mode !== d.mode && set(mode === "month" ? { mode: "month", value: 20000 } : { mode: "pct", value: 30 })}
                options={[
                  { value: "pct", label: "% of sales" },
                  { value: "month", label: "$ a month per outlet" },
                ]}
              />
              <NumberInput key={d.mode} label={d.mode === "pct" ? "% of sales" : "$ a month"} width={160} min={1} max={d.mode === "pct" ? 99 : 1_000_000} value={d.value} onChange={(value) => set({ ...d, value })} />
            </div>
          )}
        >
          <Detail label="Staff">{settingText(data.staff)}</Detail>
        </EditRow>
      </ul>
      <p className="mt-3 text-body-sm text-(--color-text-secondary)">Saving a change runs the Daily P&L again and sends you the new one. Staff cost here is an estimate. Pay per hour, under Team and shifts, is what the Schedule and Labor agents use.</p>
    </>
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
                  <TextInput label="Name" autoFocus value={d.name} onChange={(v) => set({ ...d, name: v.slice(0, FIELD_MAX) })} />
                  <TextInput label="Works" value={d.works} onChange={(v) => set({ ...d, works: v.slice(0, FIELD_MAX) })} />
                </div>
              )}
            >
              <div className="flex items-start gap-3">
                <Initials name={m.name} />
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
            <TextInput label="Changeover" width={160} autoFocus value={d.changeover} onChange={(v) => set({ ...d, changeover: v.slice(0, FIELD_MAX) })} />
            {SHIFT_KEYS.map((k) => (
              <fieldset key={k}>
                <legend className="mb-2 text-body-md text-(--color-text-primary)">{SHIFTS[k]}</legend>
                <div className="grid grid-cols-3 gap-4">
                  {ROLE_IDS.map((r) => (
                    <NumberInput key={r} label={ROLES[r]} integer min={0} max={20} value={d.needs[k][r]} onChange={(v) => set({ ...d, needs: { ...d.needs, [k]: { ...d.needs[k], [r]: v } } })} />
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
              <NumberInput key={r} label={ROLES[r]} autoFocus={i === 0} min={1} max={200} step={0.5} value={d[r]} onChange={(v) => set({ ...d, [r]: v })} />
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
              <NumberInput key={k} label={LIMITS[k].label} autoFocus={i === 0} min={LIMITS[k].min} max={LIMITS[k].max} value={d[k]} onChange={(v) => set({ ...d, [k]: v })} />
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

function Notes({ keys, data, save }: PanelProps & { keys: NoteKey[] }) {
  return (
    <ul className={rows}>
      {keys.map((k) => (
        <EditRow<string>
          key={k}
          name={NOTES[k]}
          value={data[k]}
          save={(next) => save({ [k]: next })}
          fields={(d, set) => <TextArea label={NOTES[k]} rows={5} autoFocus maxLength={noteMax(k)} value={d} onChange={set} />}
        >
          <Detail label={NOTES[k]}>{data[k].trim() || "Not added yet"}</Detail>
        </EditRow>
      ))}
    </ul>
  );
}
