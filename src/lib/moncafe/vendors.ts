// Who the restaurant orders what staff count from, as My restaurant → Vendors keeps them: where orders are emailed and what things cost.
// Shared with server/vendors.
/** `per`: "case of 12", or "bag". */
export type VendorItem = { name: string; per: string; price: number };
/** `usual`: the stock list names it for some items, so it can't be removed. Any vendor can be picked for an order.
 *  `email` "": none saved. `checked` false: the prices are KoreFi's starting ones, nobody has saved them. */
export type Vendor = { name: string; usual: boolean; email: string; checked: boolean; items: VendorItem[] };
/** `sending`: a Gmail is connected, so an order to a saved address really goes out. */
export type VendorsView = { vendors: Vendor[]; sending: boolean };
