// KoreFi Sheets writer: lets the Mon' Cafe engine write tabs of a Google Sheet you can edit (the Inventory agent's
// Week ahead, Daily count and Orders by supplier, laid out like the Daily Inventory Check sample). Set it up once:
//   1. script.google.com → New project → paste this file.
//   2. Deploy → New deployment → type Web app · Execute as: Me · Who has access: Anyone → Deploy, allow access.
//   3. In .env.local: MONCAFE_SHEETS_WEBHOOK=<the web app URL ending in /exec>, MONCAFE_SHEETS_TOKEN=<TOKEN below>.
//   After editing this file: Deploy → Manage deployments → ✏️ edit → Version: New version → Deploy (same URL).
// It only writes when the token matches, and only to sheets the account that deployed it can edit.

const TOKEN = "PASTE_MONCAFE_SHEETS_TOKEN_FROM_.env.local"; // keep the real value out of git
const GREEN = "#e2efe8"; // the sample's header fill
const YELLOW = "#fcefd1"; // the sample's "not confirmed yet" row

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.token !== TOKEN) return reply({ ok: false, error: "Wrong MONCAFE_SHEETS_TOKEN." });
    const book = SpreadsheetApp.openById(body.id);
    const tabs = body.tabs || [body];
    let rows = 0;
    tabs.forEach((t) => (rows += writeTab(book, t)));
    // A new file's empty "Sheet1" goes once the agent's tabs are there.
    const blank = book.getSheetByName("Sheet1");
    if (blank && book.getSheets().length > 1 && blank.getLastRow() === 0 && !tabs.some((t) => t.tab === "Sheet1")) book.deleteSheet(blank);
    return reply({ ok: true, rows: rows });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function writeTab(book, t) {
  const name = String(t.tab || "Sheet");
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  const rows = t.rows || [];
  const width = rows.reduce((w, r) => Math.max(w, r.length), 1);
  const grid = rows.map((r) => r.concat(Array(width - r.length).fill("")));
  const all = sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns());

  sheet.clear();
  all.setFontFamily("Arial").setFontSize(10).setFontWeight("normal").setBackground(null).setWrap(false).setVerticalAlignment("bottom").setHorizontalAlignment(null);
  if (grid.length) {
    const data = sheet.getRange(1, 1, grid.length, width);
    data.setNumberFormat("@").setValues(grid);
    // Numbers stay numbers (right-aligned, summable), percentages as the sample shows them.
    grid.forEach((r, i) =>
      r.forEach((v, j) => {
        if (typeof v === "number") sheet.getRange(i + 1, j + 1).setNumberFormat("General").setValue(v);
        else if (/^\d+%$/.test(v)) sheet.getRange(i + 1, j + 1).setNumberFormat("0%").setValue(parseInt(v, 10) / 100);
      }),
    );
    if (t.wrap) data.setWrap(true).setVerticalAlignment("top").setHorizontalAlignment("left");
  }
  const row = (i, full) => sheet.getRange(i + 1, 1, 1, full ? sheet.getMaxColumns() : width);
  (t.title || []).forEach((i) => row(i, true).setFontWeight("bold").setFontSize(12));
  (t.header || []).forEach((i) => row(i, true).setFontWeight("bold").setBackground(GREEN).setWrap(true).setVerticalAlignment("top"));
  (t.bold || []).forEach((i) => row(i, true).setFontWeight("bold"));
  (t.highlight || []).forEach((i) => row(i, false).setBackground(YELLOW));
  (t.widths || []).forEach((w, j) => w && sheet.setColumnWidth(j + 1, w));
  if (t.index) {
    book.setActiveSheet(sheet);
    book.moveActiveSheet(Math.min(t.index, book.getSheets().length));
  }
  return grid.length;
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
