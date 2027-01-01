// What the sales upload shows: shared by the page (components/onboarding/SalesUpload) and the server (server/sales).

export type SalesTotals = { orders: number; gross: number; discounts: number; refunds: number; tax: number; tips: number };
export type SalesSummary = { days: number; from: string; to: string; /** The day with the highest gross sales. */ best: { date: string; gross: number }; outlets: { name: string; gross: number; isNew?: boolean }[]; channels: { name: string; gross: number }[]; totals: SalesTotals };
/** A file that has been read but not saved. `replaces`: how many of its day, outlet and channel lines are already there. */
export type SalesPreview = { summary: SalesSummary | null; read: number; replaces: number; notes: string[]; problems: { row: number; text: string }[]; problemCount: number };
