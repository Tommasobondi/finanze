// Legge gli estratti conto in PDF (BPER e Revolut) direttamente sul dispositivo:
// il file non esce dal telefono o dal PC. Il testo si estrae con pdf.js di Mozilla
// (https://mozilla.github.io/pdf.js/), che dà ogni pezzo di testo con la sua posizione.
import { categoriaDaRegole } from "./calcoli.js";

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/6.5.438";
export const DAL = "2026-01-01";                        // si importa da qui in avanti

const MESI = { gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12 };
const RIGA_BPER = /^\s*(\d\d\/\d\d\/\d\d)\s+(\d\d\/\d\d\/\d\d)\s+([\d.]+,\d\d)(?:\s+(.*))?$/d;
const SALDO_BPER = /\d\d\/\d\d\/\d\d\s+(-?[\d.]+,\d\d)\s+SALDO (INIZIALE|FINALE)/;
const RIGA_REVOLUT = new RegExp(
  `^\\s*(\\d{1,2}) (${Object.keys(MESI).join("|")}) (\\d{4})\\s+(.+?)\\s+(\\d[\\d.]*,\\d\\d)€\\s+(-?\\d[\\d.]*,\\d\\d)€\\s*$`, "d");

const inCentesimi = (testo) => Number(testo.replaceAll(".", "").replace(",", ""));
const due = (n) => String(n).padStart(2, "0");

// toglie spazi doppi, numeri di carta (restano 4 cifre), codici lunghi
export function pulisci(descrizione) {
  return descrizione.split(/\s+/).join(" ")
    .replace(/\d{6}\*+(\d{4})/g, "*$1")
    .replace(/\b[A-Z]{2}\d\d[A-Z0-9]{11,30}\b/g, "")      // IBAN
    .replace(/\b[A-Z0-9]*\d{10,}[A-Z0-9]*\b/g, "")
    .split(/\s+/).join(" ").trim();
}

// --- dal PDF alle righe ----------------------------------------------------
// pezzi: [{str, x, y, w}] di una pagina -> righe dall'alto in basso, con le posizioni
export function componiRighe(pezzi) {
  const righe = [];
  for (const p of pezzi.filter((p) => p.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const riga = righe.at(-1);
    if (riga && Math.abs(riga.y - p.y) <= 2) riga.pezzi.push(p);
    else righe.push({ y: p.y, pezzi: [p] });
  }
  return righe.map((riga) => {
    let testo = "", fineX = null;
    const tratti = [];
    for (const p of riga.pezzi.sort((a, b) => a.x - b.x)) {
      if (fineX !== null && p.x - fineX > 1 && !testo.endsWith(" ")) testo += " ";
      tratti.push({ da: testo.length, a: testo.length + p.str.length, x: p.x, w: p.w });
      testo += p.str;
      fineX = p.x + p.w;
    }
    return { testo, tratti };
  });
}

// la posizione orizzontale del carattere i di una riga
function xDi(riga, i) {
  const t = riga.tratti.find((t) => i <= t.a) ?? riga.tratti.at(-1);
  return t.x + (t.w * Math.max(0, i - t.da)) / Math.max(1, t.a - t.da);
}

export async function righeDaPdf(dati) {
  const pdfjs = await import(`${PDFJS}/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  const documento = await pdfjs.getDocument({ data: dati }).promise;
  const pagine = [];
  for (let n = 1; n <= documento.numPages; n++) {
    const contenuto = await (await documento.getPage(n)).getTextContent();
    pagine.push(componiRighe(contenuto.items.map((i) => ({
      str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }))));
  }
  return pagine;
}

// --- BPER ------------------------------------------------------------------
export function leggiBper(pagine) {
  const movimenti = [], saldi = {};
  let ultimo = null;
  for (const pagina of pagine) {
    let soglia = null, xDescrizione = 0;
    for (const riga of pagina) {
      const t = riga.testo;
      if (t.includes("USCITE") && t.includes("ENTRATE") && t.includes("DESCRIZIONE")) {
        // a metà tra le due colonne: a sinistra uscite, a destra entrate
        soglia = (xDi(riga, t.indexOf("USCITE") + 6) + xDi(riga, t.indexOf("ENTRATE") + 7)) / 2;
        xDescrizione = riga.tratti.find((x) => x.a > t.indexOf("DESCRIZIONE"))?.x ?? 0;
        continue;
      }
      if (soglia === null) continue;
      const saldo = t.match(SALDO_BPER);
      if (saldo) { saldi[saldo[2]] = inCentesimi(saldo[1]); ultimo = null; continue; }
      const trovata = t.match(RIGA_BPER);
      if (trovata) {
        const [giorno, mese, anno] = trovata[1].split("/");
        let importo = inCentesimi(trovata[3]);
        if (xDi(riga, trovata.indices[3][1]) > soglia) importo = -importo;   // colonna ENTRATE
        ultimo = { data: `20${anno}-${mese}-${giorno}`, centesimi: importo, descrizione: trovata[4] ?? "", conto: "BPER" };
        movimenti.push(ultimo);
      } else if (t.trim()) {
        // le righe rientrate continuano la descrizione
        if (ultimo && riga.tratti[0].x >= xDescrizione - 20) ultimo.descrizione += " " + t.trim();
        else ultimo = null;
      }
    }
  }
  const torna = "INIZIALE" in saldi && "FINALE" in saldi &&
    saldi.INIZIALE - movimenti.reduce((s, m) => s + m.centesimi, 0) === saldi.FINALE;
  return { movimenti, torna };
}

// --- Revolut: solo il conto corrente (salta Pocket, stornate e sospese) ------
export function leggiRevolut(pagine) {
  const movimenti = [];
  let errori = 0, nelConto = false, soglia = null, saldoPrima = null, ultimo = null;
  for (const riga of pagine.flat()) {
    const t = riga.testo, pulita = t.trim();
    if (/^(Transazioni|Riepilogo del|In sospeso)/.test(pulita)) {
      nelConto = pulita.startsWith("Transazioni del conto");
      saldoPrima = ultimo = null;
      continue;
    }
    if (t.includes("Denaro in uscita") && t.includes("Denaro in entrata")) {
      soglia = (xDi(riga, t.indexOf("Denaro in uscita")) + xDi(riga, t.indexOf("Denaro in entrata"))) / 2;
      continue;
    }
    if (!nelConto) continue;
    const trovata = t.match(RIGA_REVOLUT);
    if (trovata) {
      let importo = inCentesimi(trovata[5]);
      const saldo = inCentesimi(trovata[6]);
      if (xDi(riga, trovata.indices[5][0]) >= soglia) importo = -importo;   // colonna "in entrata"
      if (saldoPrima !== null && saldoPrima - importo !== saldo) errori++;
      saldoPrima = saldo;
      ultimo = { data: `${trovata[3]}-${due(MESI[trovata[2]])}-${due(trovata[1])}`,
                 centesimi: importo, descrizione: trovata[4], conto: "Revolut" };
      movimenti.push(ultimo);
    } else if (ultimo && /^(A:|Da:|Carta:|Riferimento:)/.test(pulita)) {
      ultimo.descrizione += " | " + pulita;
    }
  }
  return { movimenti, torna: movimenti.length > 0 && errori === 0 };
}

// --- saldi scritti negli estratti -------------------------------------------
function saldiRevolut(pagine) {
  const righe = pagine.flat();
  const generato = righe.map((r) => r.testo.match(/Generato in data (\d{1,2}) (\w{3}) (\d{4})/)).find(Boolean);
  if (!generato) return [];
  const data = `${generato[3]}-${due(MESI[generato[2]])}-${due(generato[1])}`;
  const conto = {};
  let deposito = null, nelDeposito = false;
  for (const riga of righe) {
    const pulita = riga.testo.trim();
    if (/^(Transazioni|Riepilogo del|In sospeso)/.test(pulita)) {
      nelDeposito = pulita.startsWith("Transazioni deposito");
      continue;
    }
    const chiusura = pulita.match(/^(Conto \(conto corrente\)|Pocket personali).*?(-?[\d.]+,\d\d)€$/);
    if (chiusura) conto[chiusura[1]] = inCentesimi(chiusura[2]);
    const movimento = riga.testo.match(RIGA_REVOLUT);
    if (nelDeposito && movimento) deposito = inCentesimi(movimento[6]);
  }
  const saldi = [];
  if (Object.keys(conto).length) {
    saldi.push({ conto: "Revolut", data, fonte: "estratto", centesimi: Object.values(conto).reduce((a, b) => a + b, 0) });
  }
  if (deposito !== null) saldi.push({ conto: "Risparmi", data, fonte: "estratto", centesimi: deposito });
  // investimenti e cripto: nell'estratto c'è solo quanto hai versato meno quanto hai ripreso
  const { movimenti } = leggiRevolut(pagine);
  for (const [posto, parole] of [["Investimenti", ["CONTO DI INVESTIMENTO", "INVESTMENT ACCOUNT"]], ["Cripto", ["DIGITAL ASSETS"]]]) {
    const netto = movimenti.filter((m) => parole.some((p) => m.descrizione.toUpperCase().includes(p)))
      .reduce((s, m) => s + m.centesimi, 0);
    saldi.push({ conto: posto, data, fonte: "versato", centesimi: Math.max(netto, 0) });
  }
  return saldi;
}

function saldiBper(pagine) {
  for (const riga of pagine.flat()) {
    const t = riga.testo.match(/(\d\d)\/(\d\d)\/(\d\d)\s+(-?[\d.]+,\d\d)\s+SALDO FINALE/);
    if (t) return [{ conto: "BPER", data: `20${t[3]}-${t[2]}-${t[1]}`, centesimi: inCentesimi(t[4]), fonte: "estratto" }];
  }
  return [];
}

// --- categorie --------------------------------------------------------------
const scappa = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// prima le tue regole, poi giroconti e commissioni, poi il resto
export function categoriaAutomatica(movimento, mieiNomi, regole) {
  const d = movimento.descrizione.toUpperCase();
  const scelta = categoriaDaRegole(d, regole);
  if (scelta !== "Da classificare") return scelta;
  if (d.includes("COMMISSION")) return "Commissioni";
  if (["RIC.PREP", "POCKET", "ACCREDITA EUR"].some((p) => d.includes(p))) return "Giroconto";
  if (["PER I DEPOSIT", "DAL DEPOSITO"].some((p) => d.includes(p))) return "Risparmio";
  if (/\bRENT\b|AFFITTO/.test(d)) return "Affitto";
  if (["CONTO DI INVESTIMENTO", "INVESTMENT ACCOUNT", "DIGITAL ASSETS"].some((p) => d.includes(p))) return "Investimenti";
  const nomi = mieiNomi.map((n) => scappa(n.toUpperCase())).join("|");
  if (movimento.centesimi < 0) {
    if (/RICARICA|TOP-UP|REVOLUT/.test(d) && movimento.conto === "BPER") return "Giroconto";
    if (/^(RICARICA|TOP-UP)/.test(d) || (nomi && new RegExp(`(O/C:|DA:|DA)\\s*(${nomi})`).test(d))) return "Giroconto";
    return "Entrate";
  }
  if (nomi && new RegExp(`(FAVORE DI|A:|TRASFERIMENTO A|BONIFICO A|^A)\\s*(${nomi})`).test(d)) return "Giroconto";
  if (movimento.conto === "BPER" && d.includes("REVOLUT")) return "Giroconto";
  if (d.includes("| CARTA:") && !d.includes("PRELIEVO")) return "Altro";
  return "Da classificare";
}

// --- un estratto intero -------------------------------------------------------
export function leggiEstratto(pagine) {
  const testo = pagine.flat().map((r) => r.testo).join("\n");
  let letto, saldi;
  if (testo.includes("Revolut Bank")) [letto, saldi] = [leggiRevolut(pagine), saldiRevolut(pagine)];
  else if (testo.includes("SALDO INIZIALE") && testo.includes("USCITE")) [letto, saldi] = [leggiBper(pagine), saldiBper(pagine)];
  else return null;
  return { movimenti: letto.movimenti.filter((m) => m.data >= DAL), torna: letto.torna, saldi };
}

// un numero breve e stabile ricavato da un testo (FNV-1a), per dare un nome ai documenti
function impronta(testo) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (const c of testo) {
    a = Math.imul(a ^ c.codePointAt(0), 0x01000193) >>> 0;
    b = Math.imul(b ^ c.codePointAt(0), 0x85ebca6b) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

// lo stesso movimento ha lo stesso nome su PC e telefono: così non si raddoppia
export function conNomi(movimenti) {
  const visti = new Map();
  return movimenti.map((m) => {
    const chiave = `${m.conto}|${m.data}|${m.centesimi}|${m.descrizione}`;
    const volta = (visti.get(chiave) ?? 0) + 1;
    visti.set(chiave, volta);
    return { ...m, id: `e${impronta(chiave)}-${volta}` };
  });
}

// Unisce un estratto ai movimenti salvati: sostituisce quelli importati dello stesso
// conto e periodo (mai quelli scritti a mano) e tiene le categorie corrette da te.
export function unisci(salvati, letti, origine, mieiNomi, regole) {
  if (!letti.length) return { scrivi: [], togli: [] };
  const date = letti.map((m) => m.data).sort();
  const [inizio, fine] = [date[0], date.at(-1)];
  const vecchi = salvati.filter((m) => m.origine !== "manuale" && m.conto === letti[0].conto &&
                                       m.data >= inizio && m.data <= fine);
  const nuovi = conNomi(letti.map((m) => ({ ...m, descrizione: pulisci(m.descrizione), origine })));
  const perId = new Map(vecchi.map((m) => [m.id, m]));
  const usati = new Set();
  for (const m of nuovi) {
    // stesso nome; oppure stessa data e importo, se la descrizione è letta un po' diversa
    let prima = perId.get(m.id);
    if (!prima) {
      const simili = vecchi.filter((v) => v.data === m.data && v.centesimi === m.centesimi && !usati.has(v.id));
      if (simili.length === 1) prima = simili[0];
    }
    if (prima) usati.add(prima.id);
    m.categoria = prima?.categoria ?? categoriaAutomatica(m, mieiNomi, regole);
  }
  const idNuovi = new Set(nuovi.map((m) => m.id));
  return { scrivi: nuovi, togli: vecchi.filter((m) => !idNuovi.has(m.id)).map((m) => m.id) };
}
