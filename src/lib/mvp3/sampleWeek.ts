// The Chargebacks dashboard's sample week (Figma "Korefi – Agents" › Pinned dashboard): every one of its 33 charged-back
// orders, as plain data with no client imports, so both the app (lib/mvp3/masaFixture) and the Mon' Cafe engine's
// Telegram report (lib/moncafe/server/data) read the same orders. They add up to $397 charged, $216 won, $41 awaiting,
// $28 denied and $112 still to dispute on 9 orders.

export type SampleApp = "dd" | "ue" | "gh";
export type SampleStatus = "Won" | "Awaiting decision" | "Still to dispute" | "Denied";
/** Outlet, day (Sun, Nov 1 … Sat, Nov 7), app, item, reason, amount, status. */
export type SampleCharge = [outlet: string, day: string, app: SampleApp, item: string, reason: string, amount: number, status: SampleStatus];

export const SAMPLE_CHARGES: SampleCharge[] = [
  ["Damen", "Sun, Nov 1", "dd", "Burrito bowl", "Missing item", 12.5, "Won"],
  ["Damen", "Mon, Nov 2", "ue", "Chips & Queso", "Missing item", 6.5, "Won"],
  ["Damen", "Tue, Nov 3", "dd", "Steak taco plate", "Wrong item", 14, "Won"],
  ["Damen", "Tue, Nov 3", "ue", "Horchata", "Missing item", 4.5, "Won"],
  ["Damen", "Wed, Nov 4", "dd", "Chips & Queso", "Missing item", 6.5, "Won"],
  ["Damen", "Wed, Nov 4", "dd", "Burrito bowl", "Missing item", 12.5, "Won"],
  ["Damen", "Wed, Nov 4", "ue", "Quesadilla", "Wrong item", 11, "Awaiting decision"],
  ["Damen", "Thu, Nov 5", "dd", "Family taco pack", "Missing item", 24, "Won"],
  ["Damen", "Thu, Nov 5", "dd", "Chips & Queso", "Missing item", 6.5, "Still to dispute"],
  ["Damen", "Thu, Nov 5", "gh", "Carnitas bowl", "Food quality", 13.5, "Denied"],
  ["Damen", "Fri, Nov 6", "dd", "Steak taco plate", "Wrong item", 14, "Still to dispute"],
  ["Damen", "Fri, Nov 6", "ue", "Burrito bowl", "Food quality", 12.5, "Still to dispute"],
  ["Damen", "Sat, Nov 7", "dd", "Horchata", "Missing item", 4.5, "Won"],
  ["Damen", "Sat, Nov 7", "dd", "Carnitas bowl", "Food quality", 7.5, "Still to dispute"],
  ["Oak Park", "Mon, Nov 2", "dd", "Burrito bowl", "Missing item", 12.5, "Won"],
  ["Oak Park", "Tue, Nov 3", "dd", "Chips & Queso", "Missing item", 6.5, "Won"],
  ["Oak Park", "Wed, Nov 4", "dd", "Steak taco plate", "Wrong item", 14, "Won"],
  ["Oak Park", "Thu, Nov 5", "ue", "Quesadilla", "Wrong item", 17, "Won"],
  ["Oak Park", "Fri, Nov 6", "ue", "Horchata", "Missing item", 5, "Still to dispute"],
  ["Oak Park", "Sat, Nov 7", "dd", "Family taco pack", "Never arrived", 15.5, "Still to dispute"],
  ["Oak Park", "Sat, Nov 7", "ue", "Family taco pack", "Food quality", 21.5, "Awaiting decision"],
  ["Montrose", "Sun, Nov 1", "ue", "Burrito bowl", "Missing item", 12.5, "Won"],
  ["Montrose", "Tue, Nov 3", "dd", "Steak taco plate", "Wrong item", 14, "Won"],
  ["Montrose", "Wed, Nov 4", "dd", "Chips & Queso", "Missing item", 7, "Won"],
  ["Montrose", "Thu, Nov 5", "ue", "Horchata", "Missing item", 4.5, "Won"],
  ["Montrose", "Fri, Nov 6", "dd", "Family taco pack", "Never arrived", 30, "Still to dispute"],
  ["Halsted", "Mon, Nov 2", "dd", "Quesadilla", "Wrong item", 11, "Won"],
  ["Halsted", "Wed, Nov 4", "ue", "Burrito bowl", "Food quality", 17, "Won"],
  ["Halsted", "Thu, Nov 5", "dd", "Carnitas bowl", "Food quality", 14.5, "Denied"],
  ["Halsted", "Sat, Nov 7", "dd", "Burrito bowl", "Never arrived", 12.5, "Still to dispute"],
  ["Gurnee", "Tue, Nov 3", "gh", "Steak taco plate", "Wrong item", 15, "Won"],
  ["Gurnee", "Fri, Nov 6", "dd", "Chips & Queso", "Missing item", 8.5, "Still to dispute"],
  ["Gurnee", "Sat, Nov 7", "gh", "Burrito bowl", "Never arrived", 8.5, "Awaiting decision"],
];

/** Usual week's chargebacks, in $ (the "+$72 vs usual" chip). */
export const SAMPLE_USUAL = 325;
/** Chargebacks per week, the 11 weeks before the sample week (around the usual $325), then the sample week ($397). */
export const SAMPLE_WEEKLY = [335, 300, 340, 285, 320, 330, 305, 325, 345, 300, 365, 397];
/** Day of the sample week, Sun = 0 … Sat = 6. */
export const sampleDayIndex = (day: string) => Number(day.split(" ").pop()) - 1;
