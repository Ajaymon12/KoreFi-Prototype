// The short words on the stock-count call's screens, in the language they're counting in. The voice can say more; the
// screen shows one short line. The Spanish and Thai haven't been checked by a speaker yet.

import type { Lang } from "./languages";

const EN = {
  allow: "KoreFi needs to hear you", allowWhy: "Your browser will ask to use the microphone. Tap Allow.", go: "Continue", type: "Type instead",
  connecting: "Connecting", speaking: "Speaking", listening: "Listening", thinking: "One moment", muted: "Muted", noSignal: "No signal", again: "Say that again?", missed: "KoreFi missed it, so it isn’t counted.",
  gathering: (n: number) => `Gathering your ${n} items`, pickingUp: "KoreFi is picking up",
  tellMe: "Tell me what you have, in any order.", like: (x: string) => `Like: ${x}`,
  counted: (n: number, of: number) => `${n} of ${of} counted`, hide: "Hide list", show: "Open the list",
  youSaid: "You said", just: "Just counted", items: (n: number) => `${n} ${n === 1 ? "item" : "items"}`, each: (size: string) => `${size} each`,
  undo: "Undo", pick: "Pick from the list", left: (n: number) => `${n} ${n === 1 ? "item" : "items"} left`, leftHow: "Say a number, or say none", finish: "Finish without these", all: "That’s all",
  mutedTitle: "You’re muted", mutedWhy: "KoreFi is waiting. Your count is saved.", unmute: "Unmute", last: "Last counted",
  keep: "Keep counting. It’s saved on this phone.",
  callOn: "Call is on", back: "Back to call", itemNumber: "Item and number",
  wrong: "What went wrong?", paused: "The count is paused.", wrongs: ["Wrong number", "Wrong item", "It didn’t hear me", "Something else"], backCount: "Back to the count", noted: "Noted, thank you", notedWhy: "You can carry on counting.",
  right: "Is everything right?", check: "Check the list", yes: "Yes, that’s right", done: "done", today: "Today’s count",
  ready: "Ready to share with your manager?", share: "Share it", sharing: "Sharing", shared: (to: string) => `Shared with ${to}`, manager: "your manager", nice: (name: string) => `Nice work, ${name}. The stock count is done.`, sent: (at: string) => `Sent ${at}`, countedWord: "Counted", took: "Time taken", minutes: (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`, see: "See the count", doneButton: "Done",
  changed: (n: number) => `You changed ${n} ${n === 1 ? "number" : "numbers"}`, still: (at: string) => `Your manager still has the count from ${at}.`, what: "What changed", notYet: "Not yet", shareNew: "Share the new count",
  ended: "Call ended", saved: "Your count is saved.", soFar: "Count so far", of: (n: number, of: number) => `${n} of ${of}`, later: "Finish later", resume: "Resume call", lost: "Connection lost",
};
export type CallWords = typeof EN;
const ES: CallWords = {
  allow: "KoreFi necesita oírte", allowWhy: "El navegador pedirá usar el micrófono. Toca Permitir.", go: "Continuar", type: "Escribir",
  connecting: "Conectando", speaking: "Hablando", listening: "Escuchando", thinking: "Un momento", muted: "En silencio", noSignal: "Sin señal", again: "¿Lo repites?", missed: "KoreFi no lo oyó, así que no se contó.",
  gathering: (n) => `Preparando tus ${n} artículos`, pickingUp: "KoreFi está contestando",
  tellMe: "Dime lo que tienes, en cualquier orden.", like: (x) => `Por ejemplo: ${x}`,
  counted: (n, of) => `${n} de ${of} contados`, hide: "Ocultar lista", show: "Abrir la lista",
  youSaid: "Dijiste", just: "Recién contado", items: (n) => `${n} ${n === 1 ? "artículo" : "artículos"}`, each: (size) => `${size} cada uno`,
  undo: "Deshacer", pick: "Elegir de la lista", left: (n) => (n === 1 ? "Falta 1 artículo" : `Faltan ${n} artículos`), leftHow: "Di un número, o di ninguno", finish: "Terminar sin estos", all: "Eso es todo",
  mutedTitle: "Estás en silencio", mutedWhy: "KoreFi espera. Tu conteo está guardado.", unmute: "Activar micrófono", last: "Último contado",
  keep: "Sigue contando. Se guarda en este teléfono.",
  callOn: "Llamada activa", back: "Volver", itemNumber: "Artículo y número",
  wrong: "¿Qué salió mal?", paused: "El conteo está en pausa.", wrongs: ["Número equivocado", "Artículo equivocado", "No me oyó", "Otra cosa"], backCount: "Volver al conteo", noted: "Anotado, gracias", notedWhy: "Puedes seguir contando.",
  right: "¿Está todo bien?", check: "Ver la lista", yes: "Sí, está bien", done: "listo", today: "Conteo de hoy",
  ready: "¿Lo comparto con tu gerente?", share: "Compartir", sharing: "Compartiendo", shared: (to) => `Compartido con ${to}`, manager: "tu gerente", nice: (name) => `Buen trabajo, ${name}. El conteo está listo.`, sent: (at) => `Enviado ${at}`, countedWord: "Contados", took: "Tiempo", minutes: (n) => `${n} ${n === 1 ? "minuto" : "minutos"}`, see: "Ver el conteo", doneButton: "Listo",
  changed: (n) => `Cambiaste ${n} ${n === 1 ? "número" : "números"}`, still: (at) => `Tu gerente aún tiene el conteo de las ${at}.`, what: "Qué cambió", notYet: "Todavía no", shareNew: "Compartir el nuevo",
  ended: "Llamada terminada", saved: "Tu conteo está guardado.", soFar: "Conteo hasta ahora", of: (n, of) => `${n} de ${of}`, later: "Terminar luego", resume: "Seguir la llamada", lost: "Se perdió la conexión",
};
const TH: CallWords = {
  allow: "KoreFi ต้องได้ยินเสียงคุณ", allowWhy: "เบราว์เซอร์จะขอใช้ไมโครโฟน แตะอนุญาต", go: "ต่อไป", type: "พิมพ์แทน",
  connecting: "กำลังเชื่อมต่อ", speaking: "กำลังพูด", listening: "กำลังฟัง", thinking: "สักครู่", muted: "ปิดไมค์", noSignal: "ไม่มีสัญญาณ", again: "พูดอีกครั้งได้ไหม", missed: "KoreFi ไม่ได้ยิน เลยยังไม่ได้นับ",
  gathering: (n) => `กำลังเตรียม ${n} รายการ`, pickingUp: "KoreFi กำลังรับสาย",
  tellMe: "บอกว่ามีอะไรบ้าง เรียงแบบไหนก็ได้", like: (x) => `เช่น ${x}`,
  counted: (n, of) => `นับแล้ว ${n} จาก ${of}`, hide: "ซ่อนรายการ", show: "เปิดรายการ",
  youSaid: "คุณพูดว่า", just: "เพิ่งนับ", items: (n) => `${n} รายการ`, each: (size) => `อย่างละ ${size}`,
  undo: "เลิกทำ", pick: "เลือกจากรายการ", left: (n) => `เหลือ ${n} รายการ`, leftHow: "บอกจำนวน หรือบอกว่าไม่มี", finish: "จบโดยไม่นับที่เหลือ", all: "เท่านี้",
  mutedTitle: "ปิดไมค์อยู่", mutedWhy: "KoreFi รออยู่ บันทึกที่นับไว้แล้ว", unmute: "เปิดไมค์", last: "นับล่าสุด",
  keep: "นับต่อได้ เก็บไว้ในเครื่องนี้",
  callOn: "อยู่ในสาย", back: "กลับไปที่สาย", itemNumber: "ชื่อและจำนวน",
  wrong: "มีอะไรผิดพลาด", paused: "หยุดนับชั่วคราว", wrongs: ["จำนวนผิด", "ของผิด", "ไม่ได้ยินฉัน", "อื่นๆ"], backCount: "กลับไปนับต่อ", noted: "รับทราบ ขอบคุณ", notedWhy: "นับต่อได้เลย",
  right: "ถูกต้องทั้งหมดไหม", check: "ดูรายการ", yes: "ใช่ ถูกต้อง", done: "เสร็จ", today: "การนับวันนี้",
  ready: "ส่งให้ผู้จัดการเลยไหม", share: "ส่ง", sharing: "กำลังส่ง", shared: (to) => `ส่งให้ ${to} แล้ว`, manager: "ผู้จัดการ", nice: (name) => `เยี่ยมมาก ${name} นับสต็อกเสร็จแล้ว`, sent: (at) => `ส่งเมื่อ ${at}`, countedWord: "นับแล้ว", took: "ใช้เวลา", minutes: (n) => `${n} นาที`, see: "ดูที่นับ", doneButton: "เสร็จ",
  changed: (n) => `คุณเปลี่ยน ${n} จำนวน`, still: (at) => `ผู้จัดการยังมีจำนวนเดิมจาก ${at}`, what: "ที่เปลี่ยน", notYet: "ยังก่อน", shareNew: "ส่งจำนวนใหม่",
  ended: "วางสายแล้ว", saved: "บันทึกที่นับไว้แล้ว", soFar: "นับไปแล้ว", of: (n, of) => `${n} จาก ${of}`, later: "ค่อยทำต่อ", resume: "โทรต่อ", lost: "การเชื่อมต่อหลุด",
};
export const callWords = (lang: Lang): CallWords => (lang === "es" ? ES : lang === "th" ? TH : EN);

/** What goes on the screen of something KoreFi says: whole sentences, two lines at most. A question is never left out. */
export function shortLine(text: string, most = 72): string {
  const all = text.replace(/\s+/g, " ").trim().split(/(?<=[.?!])\s+/).filter(Boolean);
  if (all.join(" ").length <= most) return all.join(" ");
  const asks = all.findLast((s) => s.endsWith("?"));
  if (asks) return asks;
  let out = all[0] ?? "";
  for (const s of all.slice(1)) {
    if (`${out} ${s}`.length > most) break;
    out += ` ${s}`;
  }
  return out;
}
/** Their own words: no dashes or stray commas, and only the latest when it's long. */
export function shortHeard(text: string, most = 64): string {
  const t = text.replace(/\s*[—–]+\s*|\s-+\s/g, " ").replace(/\s+/g, " ").replace(/^[\s,.;]+|[\s,.;]+$/g, "");
  return t.length <= most ? t : `…${t.slice(-most).replace(/^\S*\s/, "")}`;
}
