// Counting stock in Spanish or Thai. What's said is put into the English that ./spoken reads, and KoreFi's lines are put into
// their language on the phone. A fixed list of words, not a translator: it's instant, free, and works with no signal.
// The Spanish and Thai here still need a check by someone who speaks them.

export type Lang = "en" | "es" | "th";
export const LANGS: { id: Lang; name: string; detail: string; speech: string }[] = [
  { id: "en", name: "English", detail: "English", speech: "en-US" },
  { id: "es", name: "Español", detail: "Spanish", speech: "es-MX" },
  { id: "th", name: "ไทย", detail: "Thai", speech: "th-TH" },
];
export const langId = (v: unknown): Lang => LANGS.find((l) => l.id === v)?.id ?? "en";

const THAI = /[\u0e00-\u0e7f]/;
// Words that aren't also English: "once", "no" and "son" are left out.
const SPANISH = /[ñ¿¡áéíóú]|\b(?:uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|trece|catorce|quince|veinte|treinta|cuarenta|cincuenta|cero|media|medio|bolsas?|cajas?|unidad(?:es)?|manojos?|libras?|gramos?|kilos|cerdo|puerco|pollo|pechugas?|muslos?|albahaca|aceite|ajo|chalotas?|pimientos?|pimentones|hay|nada|eso|todo|falta|donde|cuanto|cuantos|tengo|tenemos|quedan|otra|otro|quita|borra|gracias|listo|también|tambien)\b/i;
const ENGLISH = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|bags?|cases?|bundles?|pounds?|chicken|pork|basil|garlic|pepper|what|how|where)\b/i;
/** The language of what was just said, or the one they were using when it could be any ("tofu 7"). */
export const langOf = (text: string, before: Lang = "en"): Lang => (THAI.test(text) ? "th" : SPANISH.test(text) ? "es" : ENGLISH.test(text) ? "en" : before);

// ───────── Into English ─────────

const ES_ONES: Record<string, number> = { cero: 0, uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const ES_TENS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const ES_UNITS = "bolsas?|cajas?|unidad(?:es)?|manojos?|atados?|libras?|kilos?|botellas?|frascos?|paquetes?|piezas?";

/** In order: longer phrases before the words inside them. */
const ES: [RegExp, string][] = [
  // For the manager, and not today.
  [/\b(?:dile|avisa(?:le)?|avisale)(?: al?| a la)? (?:gerente|jefe|jefa|encargad[oa])(?: que)?/g, "tell the manager"],
  [/\bque (?:nos )?hace falta/g, "what's left"],
  [/\b(?:necesitamos|necesito|(?:nos )?hacen? falta|hay que comprar)\b/g, "we need"],
  [/\b(?:no aplica|hoy no(?: hay que contar)?|no usamos|no se usa)\b/g, "not applicable"],
  // Questions.
  [/\b(?:que tan grande|de que tamano|que tamano|cuanto pesa|cuanto trae|cuanto tiene)(?: (?:es|son|tiene))?/g, "how big is"],
  [/\bcuant[oa]s (?:hay|vienen|trae)?/g, "how many"],
  [/\bdonde (?:esta|estan|hay|va|van)/g, "where is"],
  [/\bque (?:me )?falta|\bque queda(?: por contar)?/g, "what's left"],
  [/\b(?:que tengo|que llevo|lee(?:me)? la lista|repite la lista)/g, "what have i counted"],
  // Stopping.
  [/\b(?:deja de hablar|no hables|callate|silencio)\b/g, "stop talking"],
  [/^(?:(?:ya|por favor|korefi|ok)[ ,]+)*(?:para|parale|alto|basta|detente|cuelga|termina la llamada|corta la llamada)(?:[ ,]+(?:ya|por favor|korefi))*[ .!]*$/g, "stop"],
  // The whole count.
  [/\b(?:eso es todo|es todo|ya termine|ya acabe|termine|he terminado|listo)\b/g, "that's all"],
  [/\b(?:todo lo demas|lo demas|el resto|los demas)(?: (?:esta|es|estan|son))?(?: en)?/g, "everything else is"],
  [/\bigual que (?:ayer|la ultima vez)/g, "same as yesterday"],
  // Corrections.
  [/\b(?:borra|quita|olvida|cancela)(?:lo)?(?: eso| el ultimo| la ultima)|\b(?:borralo|quitalo)\b/g, "scratch that"],
  [/\b(?:borra|quita|elimina)\b/g, "take off"],
  [/\b(?:cambia(?:lo|r)?|corrige(?:lo)?|pon(?:lo)?)(?: a)?\b/g, "change to"],
  [/\b(?:perdon|digo|mejor dicho|quise decir)\b/g, "i mean"],
  [/\b(?:eso era|era|eran)\b/g, "that was"],
  [/\b(?:en total)\b/g, "in all"],
  // More, and none.
  [/\botr[oa]s?\b/g, "another"],
  [/\b(?:agrega|suma|anade)(?:le)?\b/g, "add"],
  [/\bmas (?=\d)/g, "plus "],
  [/\bmenos (?=\d)/g, "minus "],
  [/\bmas\b/g, "more"],
  [/\b(?:se acabaron|se acabo|ya no hay|no hay|no queda(?:n)?|no tenemos|sin)\b/g, "out of"],
  [/\b(?:ningun[oa]?|nada)\b/g, "none"],
  // How full.
  [/\bcasi (?:vaci[oa]|se acaba)/g, "almost empty"],
  [/\bcasi llen[oa]/g, "almost full"],
  [/\b(?:un poco|un poquito)(?: de)?/g, "a little left"],
  [/\b(?:esta|estan|se echo|se echaron) (?:malas?|malos?|podridas?|podridos?|a perder|vencidas?|vencidos?)\b/g, "is bad"],
  [/\bmarinad[oa]s?\b/g, "marinated"],
  // Items.
  [/\baceite(?: vegetal| de cocina)?/g, "vegetable oil"],
  [/\b(?:chalotas?|cebolla|cebollitas?|echalot[ea]s?)(?: fritas?| crujientes?)?/g, "fried shallot"],
  [/\bajos?(?: fritos?)?/g, "fried garlic"],
  [/\b(?:carne (?:molida )?de (?:cerdo|puerco)(?: molida)?|(?:cerdo|puerco)(?: molido)?)/g, "ground pork"],
  [/\balbahaca(?: tailandesa| thai)?/g, "thai basil"],
  [/\b(?:chiles?|ajies?)(?: verdes?)?(?: tailandes(?:es)?| thai)|\bchiles? verdes?/g, "thai green chilli"],
  [/\b(?:pimientos?|pimentones|pimenton|chiles? morron(?:es)?|morron(?:es)?)/g, "bell pepper"],
  [/\bpechugas?(?: de pollo)?|\bpollo pechugas?/g, "chicken breast"],
  [/\b(?:muslos?|contramuslos?)(?: de pollo)?|\bpollo muslos?/g, "chicken thigh"],
  [/\bpollo\b/g, "chicken"],
  // Places.
  [/\b(?:en el |el )?(?:congelador)/g, "in the freezer"],
  [/\b(?:en (?:el|la) |el |la )?(?:refrigerador|refri|nevera|frigorifico)/g, "in the fridge"],
  [/\b(?:en el |el )?cuarto frio/g, "in the walk-in"],
  [/\b(?:en la |la )?linea/g, "on the line"],
  [/\b(?:en (?:el|la) |el |la )?(?:(?:estante|repisa) )?(?:principal|main) (?=\d)/g, "on main "],
  [/\b(?:en la |la )?oficina/g, "in the office"],
  [/\b(?:esta|estan) vaci[oa]s?\b/g, "is empty"],
  [/\b(?:en (?:el|la) |el |la )?(?:estante|repisa)/g, "on the shelf"],
  [/\b(?:grandes?)\b/g, "big"], [/\b(?:pequen[oa]s?|chic[oa]s?)\b/g, "small"],
  // Units and small words.
  [/\bbolsas\b/g, "bags"], [/\bbolsa\b/g, "bag"], [/\bcajas\b/g, "cases"], [/\bcaja\b/g, "case"],
  [/\b(?:unidad(?:es)?|piezas?|botellas?|frascos?|paquetes?|bloques?)\b/g, "units"],
  [/\b(?:manojos?|atados?)\b/g, "bundles"], [/\blibras?\b/g, "pounds"], [/\bgramos?\b/g, "grams"], [/\bonzas?\b/g, "ounces"], [/\bkilos?\b/g, "kilos"], [/\bdocenas?\b/g, "dozen"],
  [/\bsi\b/g, "yes"], [/\b(?:correcto|esta bien|asi es)\b/g, "correct"],
  [/\b(?:tengo|tenemos|hay|quedan|queda|son|es|esta|estan)\b/g, "is"],
  [/\bde\b/g, "of"], [/\b(?:los|las|el|la|lo)\b/g, "the"], [/\by\b/g, "and"], [/\bo\b/g, "or"], [/\b(?:tambien|solo|como|aqui|ahora|bueno|pues|gracias)\b/g, " "],
];

function fromSpanish(text: string): string {
  let t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¿¡]/g, " ");
  t = t
    // "Una bolsa y media", "media bolsa", "un cuarto de bolsa".
    .replace(new RegExp(`\\b([a-z]+|\\d+) (${ES_UNITS}) y medi[ao]\\b(?! (?:${ES_UNITS})\\b)`, "g"), (all, n: string, unit: string) => (n in ES_ONES || /^\d/.test(n) ? `${n in ES_ONES ? ES_ONES[n] : n}.5 ${unit}` : all))
    .replace(/\b([a-z]+|\d+) y medi[ao]\b/g, (all, n: string) => (n in ES_ONES || /^\d/.test(n) ? `${n in ES_ONES ? ES_ONES[n] : n}.5` : all))
    .replace(/\btres cuartos(?: de)?\b/g, "0.75")
    .replace(/\b(?:un )?cuarto de(?= )/g, "0.25")
    .replace(/\b(?:un )?tercio(?: de)?\b/g, "0.33")
    .replace(/\bmedi[ao]\b/g, "0.5")
    .replace(new RegExp(`\\b(${Object.keys(ES_TENS).join("|")})(?: y (un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve))?\\b`, "g"), (_, a: string, b?: string) => String(ES_TENS[a] + (b ? ES_ONES[b] : 0)))
    .replace(/\b(?:cien|ciento)\b(?: (\d+))?/g, (_, n?: string) => String(100 + Number(n ?? 0)))
    .replace(/\bun poc/g, "UNPOC")
    .replace(new RegExp(`\\b(?:${Object.keys(ES_ONES).join("|")})\\b`, "g"), (w) => String(ES_ONES[w]))
    .replace(/UNPOC/g, "un poc")
    .replace(/(\d+) punto (\d+)/g, "$1.$2");
  for (const [from, to] of ES) t = t.replace(from, to);
  return t.replace(/\s+/g, " ").trim();
}

const TH_DIGIT: Record<string, number> = { ศูนย์: 0, หนึ่ง: 1, เอ็ด: 1, สอง: 2, ยี่: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9 };
const TH_N = Object.keys(TH_DIGIT).join("|");
const TH_UNITS = "ถุง|ลัง|กล่อง|กำ|มัด|ขวด|กระปุก|ก้อน|แพ็ค|แพ็ก|ห่อ|อัน|ชิ้น|หน่วย|กิโลกรัม|กิโล|กรัม|ปอนด์|ออนซ์";
const TH: [string, string][] = [
  // Questions and the whole count.
  ["บอกผู้จัดการ", "tell the manager"], ["ต้องการ", "we need"], ["ต้องซื้อ", "we need"], ["ไม่ต้องนับ", "not applicable"], ["วันนี้ไม่ใช้", "not applicable"], ["ลบด้วย", "minus"], ["ว่างเปล่า", "is empty"], ["ออฟฟิศ", "in the office"],
  ["หยุดพูด", "stop talking"], ["เงียบ", "stop talking"], ["วางสาย", "stop"], ["หยุด", "stop"], ["พอแล้ว", "stop"],
  ["อยู่ที่ไหน", "Q:where is"], ["อยู่ตรงไหน", "Q:where is"], ["อยู่ไหน", "Q:where is"],
  ["ใหญ่แค่ไหน", "Q:how big is"], ["ขนาดเท่าไหร่", "Q:how big is"], ["ขนาดเท่าไร", "Q:how big is"], ["หนักเท่าไหร่", "Q:how big is"], ["หนักเท่าไร", "Q:how big is"], ["กี่กรัม", "Q:how big is"], ["กี่ปอนด์", "Q:how big is"],
  ["เหลืออะไรบ้าง", "Q:what's left"], ["เหลืออะไร", "Q:what's left"], ["ขาดอะไร", "Q:what's left"], ["นับอะไรไปแล้ว", "Q:what have i counted"],
  ["เท่านี้แหละ", "that's all"], ["เท่านี้", "that's all"], ["แค่นี้", "that's all"], ["เสร็จแล้ว", "that's all"], ["ครบแล้ว", "that's all"], ["เรียบร้อย", "that's all"],
  ["ที่เหลือทั้งหมด", "everything else is"], ["ที่เหลือ", "everything else is"], ["นอกนั้น", "everything else is"],
  ["เหมือนเมื่อวาน", "same as yesterday"], ["เท่าเดิม", "same as yesterday"], ["เท่าเมื่อวาน", "same as yesterday"],
  // Corrections.
  ["ลบอันล่าสุด", "scratch that"], ["ยกเลิก", "scratch that"], ["ลบออก", "scratch that"], ["แก้เป็น", "change to"], ["เปลี่ยนเป็น", "change to"], ["ขอโทษ", "sorry"], ["หมายถึง", "i mean"], ["อันนั้นคือ", "that was"],
  ["รวมเป็น", "in all"], ["ทั้งหมด", "in all"], ["รวม", "in all"],
  // How full, more, none.
  ["เกือบหมด", "almost empty"], ["ใกล้หมด", "almost empty"], ["เกือบเต็ม", "almost full"], ["นิดหน่อย", "a little left"], ["นิดเดียว", "a little left"],
  ["เสียแล้ว", "is bad"], ["หมดอายุ", "is expired"], ["เน่า", "is bad"], ["เสีย", "is bad"], ["หมักแล้ว", "marinated"], ["หมัก", "marinated"],
  ["เพิ่มอีก", "add"], ["เพิ่ม", "add"], ["อีก", "more"], ["ไม่มีแล้ว", "GONE"], ["หมดแล้ว", "GONE"], ["หมด", "GONE"], ["ไม่มี", "out of"],
  // Items.
  ["น้ำมันพืช", "vegetable oil"], ["น้ำมัน", "vegetable oil"], ["หอมแดงเจียว", "fried shallot"], ["หอมเจียว", "fried shallot"], ["กระเทียมเจียว", "fried garlic"], ["กระเทียม", "fried garlic"],
  ["หมูสับ", "ground pork"], ["หมูบด", "ground pork"], ["หมู", "ground pork"], ["เต้าหู้", "tofu"], ["ผักชี", "cilantro"], ["ใบโหระพา", "thai basil"], ["โหระพา", "thai basil"],
  ["พริกหวาน", "bell pepper"], ["พริกหยวก", "bell pepper"], ["พริกขี้หนูเขียว", "thai green chilli"], ["พริกขี้หนู", "thai green chilli"], ["พริกเขียว", "thai green chilli"], ["พริก", "thai green chilli"],
  ["เนื้ออกไก่", "chicken breast"], ["อกไก่", "chicken breast"], ["เนื้อสะโพกไก่", "chicken thigh"], ["สะโพกไก่", "chicken thigh"], ["น่องไก่", "chicken thigh"], ["ไก่", "chicken"],
  // Places.
  ["ช่องแช่แข็ง", "in the freezer"], ["ตู้แช่แข็ง", "in the freezer"], ["ห้องเย็น", "in the walk-in"], ["ตู้เย็น", "in the fridge"], ["บนชั้น", "on the shelf"], ["ในครัว", "on the line"], ["ชั้น", "on the shelf"],
  ["ใหญ่", "big"], ["เล็ก", "small"],
  // Units and small words.
  ["ถุง", "bags"], ["ลัง", "cases"], ["กล่อง", "cases"], ["กำ", "bundles"], ["มัด", "bundles"], ["ขวด", "units"], ["กระปุก", "units"], ["ก้อน", "units"], ["แพ็ค", "units"], ["แพ็ก", "units"], ["ห่อ", "units"], ["อัน", "units"], ["ชิ้น", "units"], ["หน่วย", "units"],
  ["กิโลกรัม", "kilos"], ["กิโล", "kilos"], ["กรัม", "grams"], ["ปอนด์", "pounds"], ["ออนซ์", "ounces"], ["โหล", "dozen"],
  ["ไม่ใช่", "no,"], ["ไม่ถูก", "no,"], ["ไม่", "no,"], ["ถูกต้อง", "yes"], ["ถูกแล้ว", "yes"], ["ใช่", "yes"], ["โอเค", "yes"], ["หรือ", "or"], ["และ", "and"], ["กับ", "and"], ["แล้วก็", "and"],
  ["ขึ้นไป", " "], ["ครับ", " "], ["ค่ะ", " "], ["คะ", " "], ["นะ", " "], ["มี", " "], ["ของ", " "], ["ใน", " "], ["ที่", " "], ["เหลือ", " "], ["ประมาณ", " "], ["แล้ว", " "], ["อยู่", " "], ["เป็น", " "], ["จำนวน", " "], ["คือ", " "],
];
const TH_WORDS = new Map(TH);
const TH_ANY = new RegExp([...TH_WORDS.keys()].sort((a, b) => b.length - a.length).join("|"), "g");

function fromThai(text: string): string {
  let t = text
    .toLowerCase()
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    // เ + เ is often typed for แ.
    .replace(/เเ/g, "แ")
    .replace(new RegExp(`(?:(${TH_N})?ร้อย)(?:(${TH_N})?สิบ(${TH_N})?|(${TH_N}))?`, "g"), (all, h?: string, ten?: string, one?: string, last?: string) => ` ${(h ? TH_DIGIT[h] : 1) * 100 + (all.includes("สิบ") ? (ten ? TH_DIGIT[ten] : 1) * 10 + (one ? TH_DIGIT[one] : 0) : last ? TH_DIGIT[last] : 0)} `)
    .replace(new RegExp(`(${TH_N})?สิบ(${TH_N})?`, "g"), (_, ten?: string, one?: string) => ` ${(ten ? TH_DIGIT[ten] : 1) * 10 + (one ? TH_DIGIT[one] : 0)} `)
    .replace(new RegExp(`(?:${TH_N})(?:จุด(${TH_N}))?`, "g"), (w, d?: string) => ` ${TH_DIGIT[w.split("จุด")[0]]}${d ? `.${TH_DIGIT[d]}` : ""} `)
    // "สองถุงครึ่ง" is two and a half bags, "ครึ่งถุง" is half a bag.
    .replace(new RegExp(`(\\d+)\\s*(${TH_UNITS})?\\s*ครึ่ง`, "g"), (_, n: string, unit?: string) => `${n}.5 ${unit ?? ""}`)
    .replace(/ครึ่ง/g, " 0.5 ")
    .replace(/เศษ 3 ส่วน 4/g, " 0.75 ")
    .replace(/เศษ 1 ส่วน 4/g, " 0.25 ");
  t = t.replace(TH_ANY, (w) => ` ${TH_WORDS.get(w)} `).replace(/\s+/g, " ").trim();
  // "ผักชีหมด": the item, then that it's gone. On its own it's everything they had to say.
  t = t.replace(/([a-z][a-z ]*?) GONE/g, "$1 0").replace(/GONE/g, "that's all");
  // The question comes last in Thai.
  const q = /Q:(where is|how big is|what's left|what have i counted)/.exec(t);
  if (q) t = `${q[1]} ${t.replace(q[0], " ").replace(/^\s*bags?\b/, "a bag of")}?`;
  return t.replace(/\s+/g, " ").trim();
}

/** What was said, in the English that ./spoken reads. */
export const toEnglish = (text: string, lang: Lang): string => (lang === "es" ? fromSpanish(text) : lang === "th" ? fromThai(text) : text);

// ───────── Into their language ─────────

const NAMES: Record<string, [string, string]> = {
  "vegetable oil": ["aceite vegetal", "น้ำมันพืช"], "fried shallot": ["chalota frita", "หอมเจียว"], "fried garlic": ["ajo frito", "กระเทียมเจียว"], "ground pork": ["carne de cerdo molida", "หมูสับ"], tofu: ["tofu", "เต้าหู้"], cilantro: ["cilantro", "ผักชี"],
  "thai basil": ["albahaca tailandesa", "โหระพา"], "bell pepper": ["pimiento", "พริกหวาน"], "thai green chilli": ["chile verde tailandés", "พริกเขียว"], "raw chicken breast": ["pechuga de pollo cruda", "อกไก่ดิบ"], "raw chicken thigh": ["muslo de pollo crudo", "สะโพกไก่ดิบ"],
};
const UNITS: Record<string, [string, string]> = {
  bag: ["bolsa", "ถุง"], bags: ["bolsas", "ถุง"], unit: ["unidad", "หน่วย"], units: ["unidades", "หน่วย"], bundle: ["manojo", "กำ"], bundles: ["manojos", "กำ"], case: ["caja", "ลัง"], cases: ["cajas", "ลัง"],
  pounds: ["libras", "ปอนด์"], pound: ["libra", "ปอนด์"], lb: ["libras", "ปอนด์"], kilos: ["kilos", "กิโล"], kilo: ["kilo", "กิโล"], grams: ["gramos", "กรัม"], ounces: ["onzas", "ออนซ์"], liters: ["litros", "ลิตร"], gallons: ["galones", "แกลลอน"],
  freezer: ["el congelador", "ช่องแช่แข็ง"], refrigerator: ["el refrigerador", "ตู้เย็น"], fridge: ["el refrigerador", "ตู้เย็น"], "walk-in": ["el cuarto frío", "ห้องเย็น"], line: ["la línea", "ในครัว"], shelf: ["el estante", "ชั้นวาง"], office: ["la oficina", "ออฟฟิศ"], minimum: ["mínimo", "ขั้นต่ำ"],
};
const NAME_RE = new RegExp(`\\b(${Object.keys(NAMES).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");
/** Names, units and lists inside a line. */
const words = (s: string, at: 0 | 1) =>
  s
    .replace(NAME_RE, (n) => NAMES[n.toLowerCase()][at])
    .replace(new RegExp(`\\b(${Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|")})\\b`, "g"), (u) => UNITS[u][at])
    .replace(/\bthe other (\d+)/g, at ? "อีก $1 รายการ" : "los otros $1")
    .replace(/\ball (\d+)(?: items)?/g, at ? "ทั้ง $1 รายการ" : "los $1 productos")
    .replace(/\bthe rest\b/g, at ? "ที่เหลือ" : "el resto")
    .replace(/\ba few more\b/g, at ? "อีกบางรายการ" : "algunos más")
    .replace(/\bof\b ?/g, at ? "" : "de ")
    .replace(/,? \band\b /g, at ? " และ" : " y ")
    .replace(/\bor\b/g, at ? "หรือ" : "o");
/** What the free voice should listen out for. */
export const hearWords = (lang: Lang): string[] => (lang === "en" ? [] : [...Object.values(NAMES), ...Object.values(UNITS)].map((x) => x[lang === "es" ? 0 : 1]));
export const itemName = (name: string, lang: Lang) => (lang === "en" ? name : cap(NAMES[name.toLowerCase()]?.[lang === "es" ? 0 : 1] ?? name));
export const unitWord = (unit: string, lang: Lang) => (lang === "en" ? unit : (UNITS[unit]?.[lang === "es" ? 0 : 1] ?? unit));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** KoreFi's lines, a sentence each. $1, $2… are names and amounts, put into the language too. */
const LINES: [RegExp, string, string][] = [
  [/^Hi (.+)\.$/, "Hola, $1.", "สวัสดี $1"],
  [/^Welcome back, (.+)\.$/, "Hola de nuevo, $1.", "ยินดีต้อนรับกลับ $1"],
  [/^Tell me what you have, in any order\.$/, "Dime lo que tienes, en cualquier orden.", "บอกได้เลยว่ามีอะไรบ้าง เรียงยังไงก็ได้"],
  [/^Tell me the rest, in any order\.$/, "Dime el resto, en cualquier orden.", "บอกที่เหลือได้เลย เรียงยังไงก็ได้"],
  [/^I still need (.+)\.$/, "Todavía falta: $1.", "ยังขาด $1"],
  [/^(?:In|On) (?:the )?(.+), I still need (.+)\.$/, "En $1 todavía falta: $2.", "ใน$1 ยังขาด $2"],
  [/^(.+), (.+) in all\.$/, "$1: $2 en total.", "$1 รวม $2"],
  [/^(.+) is (.+) already\.$/, "Ya tengo $1: $2.", "$1 มี $2 อยู่แล้ว"],
  [/^Add (.+), or change it to (.+)\?$/, "¿Sumo $1 o lo cambio a $2?", "เพิ่มอีก $1 หรือเปลี่ยนเป็น $2"],
  [/^Changed (.+) to (.+)\.$/, "Cambié $1 a $2.", "เปลี่ยน $1 เป็น $2 แล้ว"],
  [/^Changed it\.$/, "Cambiado.", "เปลี่ยนแล้ว"],
  [/^Moved (.+) to (.+)\.$/, "Pasé $1 a $2.", "ย้าย $1 ไปที่ $2 แล้ว"],
  [/^Took off the note\.$/, "Quité la nota.", "ลบโน้ตแล้ว"],
  [/^Took off (.+)\.$/, "Quité $1.", "ลบ $1 แล้ว"],
  [/^(.+) is back to (.+)\.$/, "$1 vuelve a $2.", "$1 กลับเป็น $2"],
  [/^There's nothing to undo\.$/, "No hay nada que borrar.", "ไม่มีอะไรให้ลบ"],
  [/^Left out (.+) bad\.$/, "No conté $1 en mal estado.", "ไม่นับของเสีย $1"],
  [/^How many good (.+?)\?$/, "¿Cuántas en buen estado? $1", "ของดีมีเท่าไหร่ $1"],
  [/^About how much (.+)\?$/, "¿Cuánto queda más o menos? $1", "$1 เหลือประมาณเท่าไหร่"],
  [/^A quarter, or a half\?$/, "¿Un cuarto o la mitad?", "หนึ่งในสี่ หรือครึ่งหนึ่ง"],
  [/^Is (.+) (\S+) or (\S+)\?$/, "¿$1: $2 o $3?", "$1 $2 หรือ $3"],
  [/^I put zero for (.+)\.$/, "Puse cero en $1.", "ใส่ศูนย์ให้ $1"],
  [/^(.+) is zero\.$/, "$1: cero.", "$1 เป็นศูนย์"],
  [/^Marinated chicken is counted later, so I left it out\.$/, "El pollo marinado se cuenta después, así que no lo puse.", "ไก่หมักนับทีหลัง เลยยังไม่ใส่"],
  [/^I don't have the last count for (.+)\.$/, "No tengo el último conteo de $1.", "ไม่มีจำนวนครั้งก่อนของ $1"],
  [/^I need today's numbers\.$/, "Necesito los números de hoy.", "ต้องใช้จำนวนของวันนี้"],
  [/^You usually have up to (.+)\.$/, "Normalmente tienes hasta $1.", "ปกติมีไม่เกิน $1"],
  [/^Last time it was (.+)\.$/, "La última vez fueron $1.", "ครั้งก่อนมี $1"],
  [/^Is that right\?$/, "¿Está bien?", "ถูกต้องไหม"],
  [/^That's everything\.$/, "Eso es todo.", "ครบแล้ว"],
  [/^Does it all look right\?$/, "¿Todo está bien?", "ถูกต้องทั้งหมดไหม"],
  [/^Is everything else right\?$/, "¿Lo demás está bien?", "ที่เหลือถูกต้องไหม"],
  [/^Which one is wrong\?$/, "¿Cuál está mal?", "อันไหนผิด"],
  [/^Say the item and the right number\.$/, "Di el producto y el número correcto.", "บอกชื่อของและจำนวนที่ถูกต้อง"],
  [/^Which item is that for\?$/, "¿De qué producto?", "ของอะไร"],
  [/^Say the name with the number\.$/, "Di el nombre con el número.", "บอกชื่อพร้อมจำนวน"],
  [/^I heard more than one number\.$/, "Escuché más de un número.", "ได้ยินหลายตัวเลข"],
  [/^Is (.+) for (.+)\?$/, "¿$1 es de $2?", "$1 เป็นของ $2"],
  [/^Want me to put that down\?$/, "¿Lo anoto?", "ให้จดไว้ไหม"],
  [/^I have (.+) at (.+)\.$/, "Tengo $1: $2.", "จด $1 ไว้ $2"],
  [/^Change it to (.+)\?$/, "¿Lo cambio a $1?", "เปลี่ยนเป็น $1 ไหม"],
  [/^(.+) isn't on the list, so I noted it for your manager\.$/, "$1 no está en la lista, así que lo anoté para tu gerente.", "$1 ไม่อยู่ในรายการ จดไว้ให้ผู้จัดการแล้ว"],
  [/^Noted for your manager\.$/, "Anotado para tu gerente.", "จดไว้ให้ผู้จัดการแล้ว"],
  [/^Put zero for (.+)\?$/, "¿Pongo cero en $1?", "ใส่ศูนย์ให้ $1 ไหม"],
  [/^Which one, (.+)\?$/, "¿Cuál, $1?", "อันไหน $1"],
  [/^Low: (.+)\.$/, "Queda poco: $1.", "ใกล้หมด $1"],
  [/^Nothing is low so far\.$/, "Por ahora no falta nada.", "ตอนนี้ยังไม่มีอะไรใกล้หมด"],
  [/^The minimum for (.+) is (.+)\.$/, "El mínimo de $1 es $2.", "ขั้นต่ำของ $1 คือ $2"],
  [/^(.+) isn't on the list\.$/, "$1 no está en la lista.", "$1 ไม่อยู่ในรายการ"],
  [/^I don't have (.+) on today's list\.$/, "No tengo $1 en la lista de hoy.", "$1 ไม่อยู่ในรายการวันนี้"],
  [/^Sorry, I didn't catch that\.$/, "Perdón, no te entendí.", "ขอโทษ ฟังไม่ทัน"],
  [/^OK\.$/, "Bien.", "โอเค"],
  [/^Got it\.$/, "Entendido.", "รับทราบ"],
  [/^OK, I've saved what you counted\.$/, "Bien, guardé lo que contaste.", "บันทึกที่นับแล้ว"],
  [/^Send me (.+) when you can\.$/, "Mándame $1 cuando puedas.", "ส่ง $1 มาได้เมื่อพร้อม"],
  [/^Thanks, (.+)\.$/, "Gracias, $1.", "ขอบคุณ $1"],
  [/^Bye\.$/, "Adiós.", "แล้วเจอกัน"],
  [/^Which pack size\?$/, "¿De qué tamaño es el paquete?", "แพ็คขนาดไหน"],
  [/^([\d.,]+) (fried shallot)\.$/, "$1 de $2.", "$2 $1 แพ็ค"],
  [/^How many packs of (.+), and which size\?$/, "¿Cuántos paquetes de $1, y de qué tamaño?", "$1 มีกี่แพ็ค ขนาดไหน"],
  [/^(.+) comes in packs of (.+)\.$/, "$1 viene en paquetes de $2.", "$1 มีแพ็คขนาด $2"],
  // Answers to questions.
  [/^One (.+?) of (.+) is (.+)\.$/, "1 $1 de $2 son $3.", "$2 1 $1 คือ $3"],
  [/^A case of (.+) is (.+)\.$/, "Una caja de $1 trae $2.", "$1 1 ลัง มี $2"],
  [/^(.+) (?:is|are) in the (.+)\.$/, "$1: en $2.", "$1 อยู่ใน$2"],
  [/^(.+) (?:is|are) on (Main \d+)\.$/, "$1: en $2.", "$1 อยู่ที่ $2"],
  [/^([\d.,]+ .+) is ([\d.,]+ .+)\.$/, "$1 son $2.", "$1 เท่ากับ $2"],
  [/^You said (.+)\.$/, "Dijiste $1.", "คุณบอกว่า $1"],
  [/^So far: (.+)\.$/, "Hasta ahora: $1.", "ตอนนี้มี $1"],
  [/^Nothing yet\.$/, "Todavía nada.", "ยังไม่มี"],
  [/^Tell me what you have\.$/, "Dime lo que tienes.", "บอกได้เลยว่ามีอะไรบ้าง"],
  [/^Nothing\.$/, "Nada.", "ไม่มี"],
  [/^Everything has a number\.$/, "Todo tiene número.", "มีจำนวนครบแล้ว"],
  [/^If there's none, say zero\.$/, "Si no hay, di cero.", "ถ้าไม่มี ให้บอกว่าศูนย์"],
  [/^Say half or a quarter for an open one, like half a bag\.$/, "Para una abierta di media o un cuarto, como media bolsa.", "ถ้าเปิดแล้ว ให้บอกครึ่งหรือหนึ่งในสี่ เช่น ครึ่งถุง"],
  [/^This is the count for (.+)\.$/, "Este es el conteo de $1.", "นี่คือการนับของ $1"],
  [/^Yes, I'm listening\.$/, "Sí, te escucho.", "ฟังอยู่"],
  [/^Not yet\.$/, "Todavía no.", "ยังไม่มี"],
  // The chat's own lines.
  [/^Here[’']s your count\.$/, "Este es tu conteo.", "นี่คือที่นับได้"],
  [/^If it looks right, can I share it with your manager\?$/, "Si está bien, ¿lo comparto con tu gerente?", "ถ้าถูกต้อง ส่งให้ผู้จัดการเลยไหม"],
  [/^If it looks right, can I share it with (.+)\?$/, "Si está bien, ¿lo comparto con $1?", "ถ้าถูกต้อง ส่งให้ $1 เลยไหม"],
  [/^You counted (\d+) of (\d+)\.$/, "Contaste $1 de $2.", "นับแล้ว $1 จาก $2"],
  [/^Please check it\.$/, "Revísalo, por favor.", "ช่วยตรวจดูอีกครั้ง"],
  [/^The Google Sheet is updated\.$/, "La hoja de Google está actualizada.", "อัปเดต Google Sheet แล้ว"],
  [/^Can I share it with your manager\?$/, "¿Lo comparto con tu gerente?", "ส่งให้ผู้จัดการเลยไหม"],
  [/^Can I share that with your manager\?$/, "¿Lo comparto con tu gerente?", "ส่งให้ผู้จัดการเลยไหม"],
  [/^Can I share that with (.+)\?$/, "¿Lo comparto con $1?", "ส่งให้ $1 เลยไหม"],
  [/^Shared with (.+), and the stock is updated\.$/, "Compartido con $1, y el inventario está actualizado.", "ส่งให้ $1 แล้ว และอัปเดตสต็อกแล้ว"],
  [/^The Google Sheet is updated too\.$/, "La hoja de Google también está actualizada.", "อัปเดต Google Sheet แล้วด้วย"],
  [/^The Google Sheet may not have updated\.$/, "Puede que la hoja de Google no se haya actualizado.", "Google Sheet อาจยังไม่อัปเดต"],
  [/^Carry on when you're ready\.$/, "Sigue cuando quieras.", "นับต่อได้เมื่อพร้อม"],
  [/^Did you say ([\d.,]+) (units|bags|bundles) of (.+)\?$/, "¿Dijiste $1 $2 de $3?", "$3 $1 $2 ใช่ไหม"],
  [/^Did you say ([\d.,]+) (.+)\?$/, "¿Dijiste $1 $2?", "$2 $1 ใช่ไหม"],
  [/^Send me the (?:rest|numbers) in any order\.$/, "Mándame los números en cualquier orden.", "ส่งจำนวนมาได้เลย เรียงยังไงก็ได้"],
  [/^That's (.+)\.$/, "Son $1.", "เท่ากับ $1"],
  [/^I didn[’']t find a count in that\.$/, "No encontré un número ahí.", "ไม่เจอจำนวนในข้อความ"],
  [/^Send the item and how many, like “tofu 7”\.$/, "Manda el producto y cuántos hay, como “tofu 7”.", "ส่งชื่อของและจำนวน เช่น “เต้าหู้ 7”"],
  [/^Still to count: (.+)\.$/, "Falta contar: $1.", "ยังไม่ได้นับ $1"],
  [/^Here[’']s the list\.$/, "Aquí está la lista.", "นี่คือรายการ"],
  [/^I[’']ve saved what you counted\.$/, "Guardé lo que contaste.", "บันทึกที่นับแล้ว"],
];

const lowName = (s: string) => (new RegExp(`^${NAME_RE.source}`, "i").test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** One of KoreFi's lines in their language. A sentence that isn't in the list (an answer from the AI) stays as it is. */
export function inLanguage(line: string, lang: Lang): string {
  if (lang === "en" || !line) return line;
  const at = lang === "es" ? 0 : 1;
  return line
    .split(/(?<=[.?!])\s+/)
    .map((s) => {
      const many = /^(?:How many|And) ?(?:(bags|units|bundles) of )?(.+)\?$/.exec(s);
      if (many) return at ? `${words(many[2], 1)} มีกี่${many[1] ? UNITS[many[1]][1] : "อัน"}` : cap(`¿cuánto hay de ${words(many[2], 0)}${many[1] ? ` (${UNITS[many[1]][0]})` : ""}?`).replace("¿c", "¿C");
      const odd = /^([\d.,]+) (.+)\?$/.exec(s);
      if (odd) return at ? `${words(odd[2].replace(/^(\w+) of (.+)$/, `$2 ${odd[1]} $1`).replace(/^([^\d]+)$/, `$1 ${odd[1]}`), 1)} ใช่ไหม` : `¿${odd[1]} ${words(odd[2], 0)}?`;
      for (const [re, es, th] of LINES) {
        const m = re.exec(s);
        if (m) return cap((at ? th : es).replace(/\$(\d)/g, (_, n: string) => words(lowName(m[Number(n)]), at)).trim());
      }
      return s;
    })
    .join(" ");
}

/** The call screen's own words. */
const SCREEN = {
  title: ["Today’s list", "La lista de hoy", "รายการวันนี้"], counted: ["All counted", "Todo contado", "นับครบแล้ว"], change: ["Tap one to change it", "Toca uno para cambiarlo", "แตะเพื่อแก้ไข"],
  all: ["That’s all", "Eso es todo", "เท่านี้"], finish: ["Finish without the rest", "Terminar sin el resto", "จบโดยไม่นับที่เหลือ"], yes: ["Yes, that’s right", "Sí, está bien", "ใช่ ถูกต้อง"], no: ["No", "No", "ไม่ใช่"],
  low: ["Low", "Queda poco", "ใกล้หมด"], notes: ["Notes for your manager", "Notas para tu gerente", "ข้อความถึงผู้จัดการ"], shared: ["Shared with your manager", "Compartido con tu gerente", "ส่งให้ผู้จัดการแล้ว"], na: ["Not today", "Hoy no", "วันนี้ไม่นับ"], zero: ["Yes, zero", "Sí, cero", "ใช่ ศูนย์"],
  sizes: ["2 pack sizes", "2 tamaños", "2 ขนาด"],
  add: ["Add", "Suma", "เพิ่ม"], changeTo: ["Change to", "Cambia a", "เปลี่ยนเป็น"], listening: ["Listening", "Escuchando", "กำลังฟัง"], offline: ["No signal. Keep counting, it’s saved on this phone.", "Sin señal. Sigue contando, se guarda en este teléfono.", "ไม่มีสัญญาณ นับต่อได้ เก็บไว้ในเครื่องนี้"],
} as const;
export const screenWord = (k: keyof typeof SCREEN, lang: Lang) => SCREEN[k][lang === "en" ? 0 : lang === "es" ? 1 : 2];

const ZONES: Record<string, [string, string]> = { Freezer: ["Congelador", "ช่องแช่แข็ง"], Refrigerator: ["Refrigerador", "ตู้เย็น"], Office: ["Oficina", "ออฟฟิศ"] };
export const zoneName = (zone: string, lang: Lang) => (lang === "en" ? zone : (ZONES[zone]?.[lang === "es" ? 0 : 1] ?? zone));
