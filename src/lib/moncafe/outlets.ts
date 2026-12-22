// Mon' Cafe's ten outlets: the one list behind its sales data, the account's stores and My restaurant.
// It includes the five outlets in the sample chargebacks (lib/mvp3/sampleWeek), so every report names the same stores.
import { OUTLETS } from "@/lib/finance/outlets";

const NAMES = ["Carol Stream", "71st & Western", "79th & Cicero", "87th & Stoney", "Chicago & Halsted", "Damen & Chicago", "Hyde Park", "Montrose & N Elston", "Gurnee", "Oak Park"];

export const MONCAFE_STORES = OUTLETS.filter((o) => NAMES.includes(o.name));
