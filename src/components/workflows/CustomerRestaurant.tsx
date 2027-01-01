"use client";
// A customer's My restaurant: their outlets, menu, suppliers and staff guide, to look through, add to and edit. Kori and
// the agents answer from exactly this. Mon' Cafe's page (moncafe/MyRestaurant) has the schedule and stock parts too.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Info, ListChecks, Store, Truck, Utensils } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { PickOne, TextInput } from "@/components/mvp3/controls";
import { SetupNotice } from "@/components/moncafe/parts";
import { Notes, SectionPage } from "@/components/moncafe/SectionPage";
import { Toast } from "@/components/ui/Toast";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { FIELD_MAX, type Knowledge, type OutletInfo } from "@/lib/moncafe/knowledge";
import { allows } from "@/lib/moncafe/people";
import { menuRows, type MenuRow, type OutletDraft, type RestaurantChange } from "@/lib/moncafe/restaurantChange";
import { DAYS, daysOf, hoursText, stateName } from "@/lib/moncafe/storeHours";
import { TIMEZONES, tzName } from "@/lib/moncafe/time";
import { saveBlob, xlsx } from "@/lib/xlsx";
import { AddButton, Facts, RecordList, useRecords, type Column, type FormProps } from "./RecordList";

type Change = (c: RestaurantChange) => Promise<Knowledge>;
type ListProps = { k: Knowledge; canEdit: boolean; change: Change; here: boolean; records: ReturnType<typeof useRecords> };
const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

export function CustomerRestaurant() {
  const me = useMe();
  const canEdit = !!me && allows(me, "editor");
  const { data, error, setData } = useMc(() => mc.knowledge(), "", "knowledge");
  const asked = useSearchParams().get("section");
  const [toast, setToast] = useState<string | null>(null);
  const dismiss = useCallback(() => setToast(null), []);
  const outlets = useRecords();
  const items = useRecords();
  const save = async (patch: Partial<Knowledge>) => {
    setData(await mc.saveKnowledge(patch));
    setToast("Saved");
  };
  const change: Change = async (c) => {
    const next = await mc.changeRestaurant(c);
    setData(next);
    setToast(c.was ? "Saved" : "Added");
    return next;
  };
  const body = (show: (k: Knowledge) => React.ReactNode) => (error ? <SetupNotice error={error.message} /> : data ? show(data) : <Skeleton className="h-96 w-full" />);
  const list = { canEdit, change };
  const onMenu = asked === "menu";
  const onOutlets = !["menu", "about", "suppliers", "guide"].includes(asked ?? "");
  return (
    <SectionPage
      title="My restaurant"
      path="/restaurant"
      keepMounted
      groups={[
        {
          sections: [
            { id: "outlets", label: "Outlets", Icon: Store, about: "Your stores and their hours. Kori and every agent use these.", wide: true, action: canEdit && data && <AddButton records={outlets} noun="outlet" />, content: body((k) => <Outlets k={k} {...list} here={onOutlets} records={outlets} />) },
            { id: "menu", label: "Menu", Icon: Utensils, about: "What you sell and the usual price.", wide: true, action: canEdit && data && <AddButton records={items} noun="item" />, content: body((k) => <Menu k={k} {...list} here={onMenu} records={items} />) },
            { id: "about", label: "About", Icon: Info, about: "What your restaurant is, in a few sentences. Kori and every agent read this first.", content: body((k) => <Notes keys={["about"]} data={k} save={save} readOnly={!canEdit} />) },
            { id: "suppliers", label: "Suppliers", Icon: Truck, about: "Who you order from and when they deliver.", content: body((k) => <Notes keys={["suppliers"]} data={k} save={save} readOnly={!canEdit} />) },
            { id: "guide", label: "Staff guide", Icon: ListChecks, about: "How things are done. Staff questions are answered from this.", content: body((k) => <Notes keys={["recipes", "howTo", "opening", "upkeep"]} data={k} save={save} readOnly={!canEdit} />) },
          ],
        },
      ]}
    >
      <Toast message={toast} onDismiss={dismiss} />
    </SectionPage>
  );
}

// ───────────────────────── Outlets ─────────────────────────

/** "Central", or the city for a zone that isn't in the list. */
const zoneName = (tz: string) => TIMEZONES.find((z) => z.value === tz)?.label.split(" (")[0] ?? tzName(tz);
const place = (o: OutletInfo) => [o.city, o.state].filter(Boolean).join(", ");
const none = <span className="text-(--color-text-secondary)">Not added yet</span>;
/** Wraps between day ranges, never inside a time. */
function Hours({ of: o }: { of: OutletInfo }) {
  const parts = hoursText(daysOf(o)).split(", ").filter(Boolean);
  return parts.length ? parts.map((t, i) => <span key={t}><span className="whitespace-nowrap">{t}{i < parts.length - 1 && ","}</span> </span>) : none;
}
const OUTLET_COLUMNS: Column<OutletInfo>[] = [
  { header: "Outlet", cell: (o) => o.name, className: "@2xl:w-[24%]" },
  { header: "City", cell: (o) => place(o) || none, className: "@2xl:w-[19%]" },
  { header: "Phone", cell: (o) => <span className="whitespace-nowrap tabular-nums">{o.phone || none}</span>, className: "w-36", wide: true },
  { header: "Hours", cell: (o) => <Hours of={o} />, wide: true },
];
const outletName = (o: OutletInfo) => o.name;

function downloadOutlets(outlets: OutletInfo[], tz: string) {
  const rows = outlets.map((o) => [o.name, o.street, o.city, o.state, o.zip, o.phone, zoneName(o.timezone || tz), ...daysOf(o)].map((v) => v || null));
  saveBlob(xlsx("Outlets", ["Outlet", "Address", "City", "State", "ZIP", "Phone", "Time zone", ...DAYS], rows, [26, 30, 18, 8, 12, 16, 12, ...DAYS.map(() => 18)], { filter: true }), "Outlets.xlsx");
}

function Outlets({ k, canEdit, change, here, records }: ListProps) {
  const outlets = useMemo(() => [...k.outlets].sort((a, b) => a.name.localeCompare(b.name, "en-US", { numeric: true })), [k.outlets]);
  const states = useMemo(() => [...new Set(outlets.map((o) => o.state ?? ""))].filter(Boolean).map((s) => ({ key: s, label: stateName(s) })).sort((a, b) => a.label.localeCompare(b.label)), [outlets]);
  return (
    <RecordList
      {...{ records, canEdit, here }}
      rows={outlets}
      keyOf={outletName}
      nameOf={outletName}
      underName={place}
      noun="outlet"
      tabs={states}
      tabOf={(o) => o.state ?? ""}
      tabsLabel="Outlets by state"
      allFirst
      searchLabel="Search all outlets or cities"
      searchIn={(o) => [o.name, o.street, o.city, o.state, stateName(o.state ?? ""), o.zip, o.phone, o.reportName].filter(Boolean).join(" ")}
      columns={OUTLET_COLUMNS}
      download={() => downloadOutlets(outlets, k.timezone)}
      view={(o) => (
        <>
          <Facts
            title="Details"
            rows={[
              { label: "Address", value: [o.street, o.zip].filter(Boolean).join(", ") || none },
              { label: "Phone", value: o.phone || none },
              { label: "Time zone", value: zoneName(o.timezone || k.timezone) },
              ...(o.reportName ? [{ label: "In your payout reports", value: o.reportName }] : []),
            ]}
          />
          <Facts title="Hours" rows={daysOf(o).map((h, i) => ({ label: DAYS[i], value: h || none }))} />
        </>
      )}
      form={(o, p) => <OutletForm outlet={o} tz={k.timezone} change={change} {...p} />}
    />
  );
}

const grid2 = "grid grid-cols-2 gap-3";
function OutletForm({ outlet: o, tz, change, ...p }: { outlet?: OutletInfo; tz: string; change: Change } & FormProps) {
  const [d, setD] = useState<OutletDraft>(() => ({ name: o?.name ?? "", street: o?.street ?? "", city: o?.city ?? "", state: o?.state ?? "", zip: o?.zip ?? "", phone: o?.phone ?? "", timezone: o?.timezone ?? "", days: o ? daysOf(o) : DAYS.map(() => "") }));
  const field = (key: Exclude<keyof OutletDraft, "days">, label: string, more: { type?: string; placeholder?: string } = {}) => <TextInput label={label} value={d[key]} maxLength={FIELD_MAX} onChange={(v) => setD({ ...d, [key]: v })} {...more} />;
  const zone = d.timezone || tz;
  const zones = TIMEZONES.some((z) => z.value === zone) ? [...TIMEZONES] : [{ value: zone, label: tzName(zone) }, ...TIMEZONES];
  return (
    <PanelForm
      {...p}
      label={o ? `Edit ${o.name}` : "New outlet"}
      draft={d}
      save={async () => {
        const saved = (await change({ outlet: d, ...(o && { was: o.name }) })).outlets.find((x) => same(x.name, d.name));
        p.onSaved(saved?.name, saved?.state);
      }}
    >
      {field("name", "Name")}
      {field("street", "Address")}
      <div className="grid grid-cols-[1fr_64px_112px] gap-3">
        {field("city", "City")}
        {field("state", "State")}
        {field("zip", "ZIP")}
      </div>
      <div className={grid2}>
        {field("phone", "Phone", { type: "tel" })}
        <PickOne<string> label="Time zone" value={zone} onChange={(v) => setD({ ...d, timezone: v === tz ? "" : v })} options={zones} />
      </div>
      <fieldset className="grid gap-3 pt-2">
        <div className="flex items-center justify-between gap-3">
          <legend className="contents"><span className="font-medium">Hours</span></legend>
          <Button variant="ghost" size="sm" disabled={!d.days[0].trim()} onClick={() => setD({ ...d, days: DAYS.map(() => d.days[0]) })}>Use Monday for every day</Button>
        </div>
        <div className={grid2}>
          {DAYS.map((day, i) => (
            <TextInput key={day} label={day} value={d.days[i]} maxLength={FIELD_MAX} placeholder={i ? "" : "11 AM–9 PM"} onChange={(v) => setD({ ...d, days: d.days.map((x, n) => (n === i ? v : x)) })} />
          ))}
        </div>
        <p className="text-body-sm text-(--color-text-secondary)">Closing after midnight is fine: 8 AM–3 AM. Write “Closed” for a day off.</p>
      </fieldset>
    </PanelForm>
  );
}

// ───────────────────────── Menu ─────────────────────────

const priceText = (m: MenuRow) => (m.price === null ? none : `$${m.price.toFixed(2)}`);
const MENU_COLUMNS: Column<MenuRow>[] = [
  { header: "Item", cell: (m) => m.name },
  { header: "Price", cell: priceText, className: "w-32 text-right tabular-nums" },
];
const itemKey = (m: MenuRow) => `${m.section}|${m.name}`;

function Menu({ k, canEdit, change, here, records }: ListProps) {
  const items = useMemo(() => menuRows(k.menu), [k.menu]);
  const sections = useMemo(() => [...new Set(items.map((m) => m.section))], [items]);
  return (
    <RecordList
      {...{ records, canEdit, here }}
      rows={items}
      keyOf={itemKey}
      nameOf={(m) => m.name}
      underName={(m) => m.section}
      noun="item"
      tabs={sections.map((s) => ({ key: s, label: s }))}
      tabOf={(m) => m.section}
      tabsLabel="Menu sections"
      searchLabel="Search all menu items"
      searchIn={(m) => `${m.name} ${m.section}`}
      columns={MENU_COLUMNS}
      download={() => saveBlob(xlsx("Menu", ["Section", "Item", "Price"], items.map((m) => [m.section, m.name, m.price]), [22, 44, 12], { types: [undefined, undefined, "money"], filter: true }), "Menu.xlsx")}
      view={(m) => <Facts title="Details" rows={[{ label: "Price", value: priceText(m) }, { label: "Section", value: m.section }]} />}
      form={(m, p) => <ItemForm item={m} sections={sections} change={change} {...p} />}
    />
  );
}

const NEW = "\n";
function ItemForm({ item, sections, change, ...p }: { item?: MenuRow; sections: string[]; change: Change } & FormProps) {
  const [d, setD] = useState({ name: item?.name ?? "", price: item?.price?.toFixed(2) ?? "", section: item?.section ?? p.tab ?? sections[0] ?? NEW, fresh: "" });
  const home = d.section === NEW ? d.fresh : d.section;
  const save = async () => {
    const typed = d.price.trim().replace(/^\$\s*/, "");
    if (typed && !/^\d+(\.\d{1,2})?$/.test(typed)) throw new Error("Write the price like 10.69, or leave it empty.");
    const { menu } = await change({ item: { section: home, name: d.name, price: typed ? Number(typed) : null }, ...(item && { was: item }) });
    const saved = menuRows(menu).find((m) => same(m.name, d.name) && same(m.section, home.replace(/:/g, " ")));
    p.onSaved(saved && itemKey(saved), saved?.section);
  };
  return (
    <PanelForm {...p} label={item ? `Edit ${item.name}` : "New item"} draft={d} save={save}>
      <TextInput label="Name" value={d.name} maxLength={FIELD_MAX} onChange={(name) => setD({ ...d, name })} />
      <TextInput label="Price in dollars (optional)" value={d.price} inputMode="decimal" placeholder="10.69" maxLength={12} onChange={(price) => setD({ ...d, price })} />
      {sections.length > 0 && <PickOne<string> label="Section" value={d.section} onChange={(section) => setD({ ...d, section })} options={[...sections.map((s) => ({ value: s, label: s })), { value: NEW, label: "New section" }]} />}
      {d.section === NEW && <TextInput label="New section's name" value={d.fresh} maxLength={FIELD_MAX} onChange={(fresh) => setD({ ...d, fresh })} />}
    </PanelForm>
  );
}

/** A form in the side panel, whose Save and Cancel are the panel's own. `draft`: what's typed, to know if it changed. */
function PanelForm({ id, label, draft, save, onDirty, onBusy, children }: Pick<FormProps, "id" | "onDirty" | "onBusy"> & { label: string; draft: unknown; save: () => Promise<void>; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = JSON.stringify(draft);
  const [start] = useState(now);
  useEffect(() => onDirty(now !== start), [now, start, onDirty]);
  const working = (on: boolean) => (setBusy(on), onBusy(on));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    working(true);
    setError(null);
    await save().catch((err: Error) => setError(err.message));
    working(false);
  };
  return (
    <form id={id} aria-label={label} onSubmit={submit} className="grid gap-4">
      {children}
      {error && <p role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })} className="text-body-md text-(--color-text-danger)">{error}</p>}
    </form>
  );
}
