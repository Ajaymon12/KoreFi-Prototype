import { redirect } from "next/navigation";

// Mon' Cafe's automations are its agents now (components/moncafe): old links go to Agents.
export default function Page() {
  redirect("/agents");
}
