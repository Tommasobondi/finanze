// I conti dell'app: nessuna grafica, solo funzioni che ricevono dati e restituiscono numeri.
// I soldi sono sempre in CENTESIMI interi (con i decimali il computer sbaglia di poco).
// Nei movimenti i centesimi sono positivi se escono e negativi se entrano.

export const RISPARMIO = "Risparmio e investimenti";
export const VOCI = ["Affitto", "Casa", "Macchina", "Abbonamenti", "Mediche", "Altro", RISPARMIO];
export const VOCI_VARIABILI = ["Casa", "Altro"];        // solo per queste si fa la proporzione
export const ANNUALE = "Spese extra";                    // si contano sull'anno, non nel mese
export const VOCI_FISSE = ["Affitto", "Casa", "Macchina", "Abbonamenti"];
export const CONTI = ["BPER", "Prepagata BPER", "Revolut", "Contanti"];
export const POSTI = ["Revolut", "BPER", "Risparmi", "Investimenti", "Cripto", "Contanti", "Prepagata BPER"];
export const TIPI_STRUMENTO = ["ETF", "Azione", "Obbligazione", "Cripto", "Altro"];

// ogni categoria finisce dentro una voce del piano (null = non conta nelle voci)
export const CATEGORIE = {
  "Affitto": "Affitto", "Spese casa": "Casa", "Supermercato": "Casa", "Macchina": "Macchina",
  "Abbonamenti": "Abbonamenti", "Mediche": "Mediche", "Altro": "Altro", "Commissioni": "Altro",
  "Spese extra": null, "Risparmio": RISPARMIO, "Investimenti": RISPARMIO,
  "Entrate": null, "Giroconto": null, "Da classificare": null,
};

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });
export const formatoEuro = (centesimi) => euro.format(centesimi / 100);

const somma = (numeri) => numeri.reduce((a, b) => a + b, 0);
const zeri = (chiavi) => Object.fromEntries(chiavi.map((k) => [k, 0]));
const giorniDelMese = (mese) => {                       // "2027-02" -> 28
  const [anno, numero] = mese.split("-").map(Number);
  return new Date(anno, numero, 0).getDate();
};
const mesiOrdinati = (movimenti) => [...new Set(movimenti.map((m) => m.data.slice(0, 7)))].sort();

// minuscole e senza accenti, per confrontare
export const semplice = (testo) => testo.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

// sceglie la categoria cercando le parole delle regole: prima le più lunghe, più precise
export function categoriaDaRegole(descrizione, regole) {
  const testo = semplice(descrizione);
  for (const regola of [...regole].sort((a, b) => b.parola.length - a.parola.length)) {
    const parola = semplice(regola.parola.trim());
    if (parola && testo.includes(parola)) return regola.categoria;
  }
  return "Da classificare";
}

// il piano salvato, con lo stipendio letto, la somma degli abbonamenti e la quota risparmio
export function pianoCompleto(salvato, stipendioLettoCent, abbonamenti) {
  const piano = { Affitto: 0, Casa: 0, Macchina: 0, Quota: 25, Stipendio: stipendioLettoCent, ...salvato };
  piano.Abbonamenti = somma(abbonamenti.map((a) => piano[a.nome] ?? 0));
  piano[RISPARMIO] = Math.round((piano.Stipendio * piano.Quota) / 100);
  return piano;
}

// l'ultimo stipendio visto su BPER: entrate da 500 € in su, sommate per mese
export function stipendioLetto(movimenti) {
  const grandi = movimenti.filter((m) => m.conto === "BPER" && m.categoria === "Entrate" && -m.centesimi >= 50000);
  if (!grandi.length) return [0, null];
  const mese = mesiOrdinati(grandi).at(-1);
  return [-somma(grandi.filter((m) => m.data.startsWith(mese)).map((m) => m.centesimi)), mese];
}

export function spesoDelMese(movimenti, mese) {
  const perVoce = zeri(VOCI), perCategoria = zeri(Object.keys(CATEGORIE));
  for (const m of movimenti) {
    if (!m.data.startsWith(mese)) continue;
    const categoria = m.categoria in CATEGORIE ? m.categoria : "Da classificare";
    perCategoria[categoria] += m.centesimi;
    if (CATEGORIE[categoria]) perVoce[CATEGORIE[categoria]] += m.centesimi;
  }
  return [perVoce, perCategoria];
}

// l'ultimo mese coperto dagli estratti di TUTTI i conti (dati almeno fino al giorno 25)
export function ultimoMeseCompleto(movimenti) {
  const ultime = {};
  for (const m of movimenti) {
    if (m.origine && m.origine !== "manuale") {
      if (!ultime[m.conto] || m.data > ultime[m.conto]) ultime[m.conto] = m.data;
    }
  }
  if (!Object.keys(ultime).length) return null;
  let [anno, mese, giorno] = Object.values(ultime).sort()[0].split("-").map(Number);
  if (giorno < 25) [anno, mese] = mese > 1 ? [anno, mese - 1] : [anno - 1, 12];
  return `${anno}-${String(mese).padStart(2, "0")}`;
}

// speso medio per voce negli ultimi mesi completi prima di `mese`
export function mediaMesiPrima(movimenti, mese, quanti = 3) {
  const fine = ultimoMeseCompleto(movimenti);
  const mesi = mesiOrdinati(movimenti).filter((x) => x < mese && (!fine || x <= fine)).slice(-quanti);
  if (!mesi.length) return [{}, []];
  const somme = zeri([...VOCI, "Da classificare"]);
  for (const altro of mesi) {
    const [perVoce, perCategoria] = spesoDelMese(movimenti, altro);
    for (const voce of VOCI) somme[voce] += perVoce[voce];
    somme["Da classificare"] += perCategoria["Da classificare"];
  }
  return [Object.fromEntries(Object.entries(somme).map(([v, s]) => [v, Math.round(s / mesi.length)])), mesi];
}

// quanto spenderai in una voce a fine mese: è una stima semplice
export function previsione(voce, previsto, speso, mese, oggi) {
  const meseDiOggi = oggi.slice(0, 7);
  if (mese < meseDiOggi) return speso;                  // mese finito: lo speso vero
  if (mese > meseDiOggi) return previsto;               // mese non iniziato: il piano
  if (!VOCI_VARIABILI.includes(voce)) return Math.max(previsto, speso);
  const ritmo = Math.round((speso * giorniDelMese(mese)) / Number(oggi.slice(8, 10)));
  return voce === "Casa" ? Math.max(previsto, ritmo) : ritmo;
}

export function resoconto(piano, movimenti, mese, oggi) {
  const [perVoce, perCategoria] = spesoDelMese(movimenti, mese);
  const righe = VOCI.map((voce) => {
    const previsto = piano[voce] ?? 0, speso = perVoce[voce];
    return { voce, previsto, speso, resta: previsto - speso,
             previsione: previsione(voce, previsto, speso, mese, oggi) };
  });
  return [righe, perCategoria];
}

// le fette della torta del mese: [[nome, centesimi]]
export function fetteMese(piano, movimenti, mese, oggi) {
  const [righe, perCategoria] = resoconto(piano, movimenti, mese, oggi);
  const fette = righe.map((r) => [r.voce, Math.max(r.previsione, 0)]);
  fette.push(["Da classificare", Math.max(perCategoria["Da classificare"], 0)]);
  if (mese >= oggi.slice(0, 7)) {
    const libero = (piano.Stipendio ?? 0) - somma(fette.map((f) => f[1])) - Math.max(perCategoria[ANNUALE], 0);
    fette.push(["Libero", Math.max(libero, 0)]);
  }
  return fette;
}

// quanto spostare su Revolut: tutto il piano, tranne gli abbonamenti che escono da BPER
export function divisioneConti(piano, abbonamenti) {
  const daBper = somma(abbonamenti.filter((a) => a.conto === "BPER").map((a) => piano[a.nome] ?? 0));
  const assegnato = somma(VOCI.map((v) => piano[v] ?? 0));
  const suRevolut = assegnato - daBper;
  return { suRevolut, suBper: (piano.Stipendio ?? 0) - suRevolut, nonAssegnato: (piano.Stipendio ?? 0) - assegnato };
}

// stipendio - spese fisse - risparmio - quello che hai già speso per il resto
export function disponibile(piano, movimenti, mese, oggi) {
  const [perVoce, perCategoria] = spesoDelMese(movimenti, mese);
  const fisse = somma(VOCI_FISSE.map((v) => Math.max(piano[v] ?? 0, perVoce[v])));
  const daParte = Math.max(piano[RISPARMIO], perVoce[RISPARMIO]);
  const speso = perVoce.Mediche + perVoce.Altro + perCategoria["Da classificare"] + perCategoria[ANNUALE];
  const resta = (piano.Stipendio ?? 0) - fisse - daParte - speso;
  let giorni = giorniDelMese(mese);
  if (mese === oggi.slice(0, 7)) giorni -= Number(oggi.slice(8, 10)) - 1;   // i giorni che restano
  return [resta, Math.max(Math.round(resta / giorni), 0)];
}

// affitto e abbonamenti: [nome, importo del piano, data del pagamento o null]
export function scadenze(piano, movimenti, mese, abbonamenti) {
  const uscite = movimenti.filter((m) => m.data.startsWith(mese) && m.centesimi > 0);
  const ultima = (righe) => righe.map((m) => m.data).sort().at(-1) ?? null;
  return [
    ["Affitto", piano.Affitto ?? 0, ultima(uscite.filter((m) => m.categoria === "Affitto"))],
    ...abbonamenti.map((a) => [a.nome, piano[a.nome] ?? 0, ultima(uscite.filter((m) =>
      m.categoria === "Abbonamenti" && a.parole.some((p) => m.descrizione.toLowerCase().includes(p.toLowerCase()))))]),
  ];
}

export function extraAnno(movimenti, anno) {
  const righe = movimenti.filter((m) => m.categoria === ANNUALE && m.data.startsWith(anno));
  return [somma(righe.map((m) => m.centesimi)), righe];
}

// speso per voce negli ultimi mesi completi: [mesi, {voce: [valori]}]
export function andamento(movimenti, quanti = 6) {
  const fine = ultimoMeseCompleto(movimenti);
  const mesi = mesiOrdinati(movimenti).filter((x) => !fine || x <= fine).slice(-quanti);
  const voci = [...VOCI.filter((v) => v !== RISPARMIO), "Da classificare"];
  const serie = Object.fromEntries(voci.map((v) => [v, []]));
  for (const mese of mesi) {
    const [perVoce, perCategoria] = spesoDelMese(movimenti, mese);
    for (const v of voci) serie[v].push(Math.max(v in perVoce ? perVoce[v] : perCategoria[v], 0));
  }
  return [mesi, serie];
}

export function doveSpendi(movimenti, mesi, quanti = 10) {
  const somme = new Map();
  for (const m of movimenti) {
    const voce = CATEGORIE[m.categoria];
    const eSpesa = (voce && voce !== RISPARMIO) || m.categoria === "Da classificare";
    if (!eSpesa || m.centesimi <= 0 || !mesi.includes(m.data.slice(0, 7))) continue;
    const nome = m.descrizione.split(" | ")[0];
    const [totale, volte] = somme.get(nome) ?? [0, 0];
    somme.set(nome, [totale + m.centesimi, volte + 1]);
  }
  return [...somme].map(([nome, [t, v]]) => [nome, t, v]).sort((a, b) => b[1] - a[1]).slice(0, quanti);
}

export function descrizioniFrequenti(movimenti, quante = 15) {
  const conta = new Map();
  for (const m of movimenti) {
    if (m.categoria !== "Da classificare") continue;
    const nome = m.descrizione.split(" | ")[0];
    conta.set(nome, (conta.get(nome) ?? 0) + 1);
  }
  return [...conta].sort((a, b) => b[1] - a[1]).slice(0, quante);
}

// guida Consob: https://www.consob.it/web/investor-education/la-pianificazione-finanziaria
export function fondoEmergenza(spesaMedia, volte, gia, alMese) {
  const obiettivo = spesaMedia * volte, manca = Math.max(obiettivo - gia, 0);
  return [obiettivo, manca, alMese > 0 ? Math.ceil(manca / alMese) : null];
}

// la regola 50-30-20; quali voci sono necessità e quali desideri è una scelta di questa app
export function regola503020(medie, stipendio) {
  const gruppi = [["Necessità", [...VOCI_FISSE, "Mediche"], 50], ["Desideri", ["Altro"], 30],
                  ["Senza categoria", ["Da classificare"], null]];
  const righe = gruppi.map(([gruppo, voci, consob]) => ({ gruppo, consob, centesimi: somma(voci.map((v) => medie[v] ?? 0)) }));
  righe.push({ gruppo: "Quello che resta", consob: 20, centesimi: stipendio - somma(righe.map((r) => r.centesimi)) });
  for (const r of righe) r.percento = stipendio ? Math.round((100 * r.centesimi) / stipendio) : 0;
  return righe;
}

// il saldo che vale per ogni posto; un valore "versato" conta meno di qualsiasi saldo vero
export function saldiPiuRecenti(righe) {
  const peso = (r) => `${r.fonte !== "versato" ? 1 : 0}|${r.data}|${r.fonte === "manuale" ? 1 : 0}`;
  const scelti = {};
  for (const r of righe) if (!scelti[r.conto] || peso(r) >= peso(scelti[r.conto])) scelti[r.conto] = r;
  return scelti;
}

export function fettePatrimonio(saldi, valoreRegistro = 0) {
  return POSTI.map((posto) => {
    const saldo = saldi[posto];
    let centesimi = saldo ? saldo.centesimi : 0;
    if (posto === "Investimenti" && valoreRegistro && (!saldo || saldo.fonte !== "manuale")) centesimi = valoreRegistro;
    return [posto, Math.max(centesimi, 0)];
  });
}

// per ogni strumento: quanto hai messo, quanto vale e la differenza
export function riepilogoInvestimenti(acquisti, valori) {
  const ultimoValore = {};
  for (const v of [...valori].sort((a, b) => a.data.localeCompare(b.data) || a.modificato - b.modificato)) ultimoValore[v.strumento] = v.centesimi;
  const righe = new Map();
  for (const a of acquisti) {
    const r = righe.get(a.strumento) ?? { strumento: a.strumento, tipo: a.tipo, messo: 0, costi: 0 };
    r.messo += a.centesimi + a.costi;
    r.costi += a.costi;
    righe.set(a.strumento, r);
  }
  return [...righe.values()].map((r) => {
    const valore = ultimoValore[r.strumento] ?? null;
    return { ...r, valore, differenza: valore === null ? null : valore - r.messo };
  });
}

// valore finale mettendo la stessa cifra ogni mese: i rendimenti sono IPOTESI
export function scenarioAccumulo(alMese, anni, rendimentoAnnuo, costoAnnuo = 0) {
  const mensile = (1 + (rendimentoAnnuo - costoAnnuo) / 100) ** (1 / 12) - 1;
  let valore = 0;
  for (let i = 0; i < anni * 12; i++) valore = (valore + alMese) * (1 + mensile);
  return Math.round(valore);
}
