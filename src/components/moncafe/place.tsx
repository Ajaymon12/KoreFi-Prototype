"use client";
// Where the agent screens are being shown: Mon' Cafe's workspace (/agent, the default), or a customer's own workflows
// (/workflows). The screens are the same; their links, and the steps on offer, aren't.
import { createContext, useContext } from "react";

export type Place = {
  /** Any restaurant but the demo (lib/moncafe/customer). */
  customer: boolean;
  home: string;
  homeLabel: string;
  /** An agent's screen. `more`: "&tab=runs". */
  agent: (id: string, more?: string) => string;
  /** Where the time zone and the Telegram bot are set. */
  timezone: string;
  telegram: string;
};

const WORKSPACE: Place = { customer: false, home: "/agents", homeLabel: "Agents", agent: (id, more = "") => `/agent?id=${id}${more}`, timezone: "/settings?section=general", telegram: "/integrations?app=telegram" };
export const CUSTOMER: Place = { customer: true, home: "/workflows", homeLabel: "Workflows", agent: (id, more = "") => `/workflows/open?id=${id.replace(/^flow:/, "")}${more}`, timezone: "/welcome", telegram: "/welcome" };

const Context = createContext<Place>(WORKSPACE);
export const PlaceProvider = Context.Provider;
export const usePlace = () => useContext(Context);
