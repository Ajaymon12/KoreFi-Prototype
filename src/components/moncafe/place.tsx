"use client";
// Whose agent screens these are: Mon' Cafe's (the default) or a customer's. The screens and pages are the same; the steps
// on offer, and where messages are set up, aren't.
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
export const CUSTOMER: Place = { ...WORKSPACE, customer: true, telegram: "/welcome" };

const Context = createContext<Place>(WORKSPACE);
export const PlaceProvider = Context.Provider;
export const usePlace = () => useContext(Context);
