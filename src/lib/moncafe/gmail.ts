// The connected Gmail as Integrations shows it. Shared by the page and server/gmail, so no secrets here.
/** How the last email went. `what`: "Stock count, Hyde Park". */
export type GmailLast = { at: string; what: string; to: string[]; ok: boolean };
export type GmailView = {
  /** Google's client id and secret are on the server. */
  setUp: boolean;
  /** The address to give Google when setting that up. */
  callback: string;
  account: { email: string; by: string; at: string; /** It has to be connected again. */ ended: boolean; last: GmailLast | null } | null;
};
