// Le schermate. Lo schema è semplice: ogni volta che cambiano i dati o la scelta,
// "disegna()" riscrive la pagina; i tocchi si ascoltano tutti in un punto solo.
import * as C from "./calcoli.js";
import { apriArchivio, idNuovo } from "./archivio.js";
import { torta, colonne, COLORE } from "./grafici.js";
import { PRODOTTI } from "./revolut.js";
import { righeDaPdf, leggiEstratto, unisci, conNomi, pulisci } from "./importa.js";
import { config } from "./config.js";

const NOMI_MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const CONSOB = "https://www.consob.it/web/investor-education/la-pianificazione-finanziaria";
const radice = document.getElementById("app");
const euro = C.formatoEuro;

let archivio, dati = null, stato = {}, utente;
const ui = { scheda: "mese", mese: null, fetta: null, rapporto: null, conferma: null, aperti: new Set(), avviso: "",
             scenario: { alMese: null, anni: 10, male: -5, medio: 0, bene: 5, costo: 0.2 } };

// --- piccoli aiuti ------------------------------------------------------------
const h = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const due = (n) => String(n).padStart(2, "0");
const giorno = (d = new Date()) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
const dataIt = (t) => t.split("-").reverse().join("/");
const nomeMese = (m) => `${NOMI_MESI[Number(m.slice(5)) - 1].toLowerCase()} ${m.slice(0, 4)}`;
const meseCorto = (m) => `${NOMI_MESI[Number(m.slice(5)) - 1].slice(0, 3).toLowerCase()} ${m.slice(2, 4)}`;
const piuMesi = (m, n) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1); return giorno(d).slice(0, 7); };
// "12,50" o "12.50" -> 1250 centesimi; null se vuoto o non è un numero
const centesimi = (testo) => { const n = Number(String(testo).trim().replace(",", ".")); return String(testo).trim() && Number.isFinite(n) ? Math.round(n * 100) : null; };
const scelte = (voci, scelta) => voci.map((v) => `<option ${v === scelta ? "selected" : ""}>${h(v)}</option>`).join("");
const carta = (titolo, dentro) => `<section class="carta">${titolo ? `<h2>${titolo}</h2>` : ""}${dentro}</section>`;
const maiuscola = (testo) => testo.replace(/^./, (c) => c.toUpperCase());
const riquadro = (id, titolo, dentro) => `<details data-id="${id}" ${ui.aperti.has(id) ? "open" : ""}><summary>${titolo}</summary>${dentro}</details>`;
const tabella = (testate, righe) => `<div class="scorri"><table><thead><tr>${testate.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
  <tbody>${righe.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

// --- quello che si ricava dai dati --------------------------------------------
function quadro() {
  const oggi = giorno();
  const abbonamenti = dati.impostazioni.abbonamenti ?? [];
  const inizio = dati.impostazioni.inizio ?? oggi.slice(0, 7);
  const attuale = oggi.slice(0, 7) > inizio ? oggi.slice(0, 7) : inizio;
  // si parte da zero: quello che viene prima del primo mese resta salvato, ma non si conta
  const movimenti = dati.movimenti.filter((m) => m.data.slice(0, 7) >= inizio);
  const mesi = [...new Set(movimenti.map((m) => m.data.slice(0, 7)))].sort();
  const [letto, meseLetto] = C.stipendioLetto(dati.movimenti);
  const piano = C.pianoCompleto(dati.piano, letto, abbonamenti);
  const saldi = C.saldiPiuRecenti(dati.saldi);
  const riepilogo = C.riepilogoInvestimenti(dati.acquisti, dati.valori);
  const soldi = C.fettePatrimonio(saldi, riepilogo.reduce((s, r) => s + (r.valore ?? 0), 0), Math.max(0, ...dati.valori.map((v) => v.modificato ?? 0)));
  return { oggi, abbonamenti, inizio, attuale, mesi, letto, meseLetto, piano, saldi, riepilogo, soldi, movimenti, acquisti: dati.acquisti };
}

const INVESTITI = ["Investimenti", "Cripto"];
const DA_PARTE = ["Risparmi", ...INVESTITI];          // gli investimenti sono una parte dei risparmi
const quanto = (q, posti) => q.soldi.filter(([n]) => posti.includes(n)).reduce((s, [, c]) => s + c, 0);

// il numero grande in cima alla scheda
const numero = (sopra, cifra, sotto) => `<section class="carta numero"><span>${sopra}</span><strong>${euro(cifra)}</strong><span>${sotto}</span></section>`;

function barra(testo, fatto, obiettivo, colore) {
  const quota = obiettivo > 0 ? Math.min(Math.max(fatto / obiettivo, 0), 1) * 100 : 0;
  return `<div class="barra"><span>${testo}: <b>${euro(fatto)}</b> di ${euro(obiettivo)}</span><div><i style="width:${quota}%;background:${colore}"></i></div></div>`;
}

// torta con la sua legenda; con "tocca" le voci aprono il dettaglio
function grafico(fette, tocca) {
  const voci = fette.filter(([, c]) => c > 0);
  if (!voci.length) return `<p class="nota">Niente da mostrare.</p>`;
  return torta(fette, euro) + `<div class="legenda">${voci.map(([n, c]) =>
    `<button ${tocca ? `data-azione="fetta" data-nome="${n}"` : ""}><i style="background:${COLORE[n]}"></i>${n}<b>${euro(c)}</b></button>`).join("")}</div>`;
}

// una riga per movimento: toccandola si cambia categoria o si elimina
function lista(righe) {
  if (!righe.length) return `<p class="nota">Nessun movimento.</p>`;
  return [...righe].sort((a, b) => b.data.localeCompare(a.data)).map((m) => `<details class="riga" data-id="m:${h(m.id)}" ${ui.aperti.has("m:" + m.id) ? "open" : ""}>
    <summary><span>${h(m.descrizione.split(" | ")[0]) || "senza descrizione"}<small>${dataIt(m.data)} · ${h(m.categoria)}</small></span><b>${euro(m.centesimi)}</b></summary>
    <p class="nota">Conto: ${h(m.conto)}</p>
    <select data-azione="categoria" data-id="${h(m.id)}" aria-label="Categoria">${scelte(Object.keys(C.CATEGORIE), m.categoria)}</select>
    <button class="leggero" data-azione="elimina" data-raccolta="movimenti" data-id="${h(m.id)}">${ui.conferma === m.id ? "Confermi?" : "Elimina"}</button></details>`).join("");
}

// --- Mese: quanto puoi ancora spendere ----------------------------------------
function dettaglio(q, fetta) {
  if (fetta === "Libero") return `<p class="nota">La parte dello stipendio che il piano non ha assegnato.</p>`;
  if (fetta === C.RISPARMIO) return `<p class="nota">Il ${q.piano.Quota}% dello stipendio: ${euro(q.piano.InContanti)} in contanti e ${euro(q.piano.DaInvestire)} investiti. Lo segui in Risparmi.</p>`;
  const previsto = q.piano[fetta] ? `<p class="nota">Nel piano: ${euro(q.piano[fetta])} al mese.</p>` : "";
  return `<h2>${fetta}</h2>${previsto}` + lista(q.movimenti.filter((m) =>
    m.data.startsWith(q.attuale) && (C.CATEGORIE[m.categoria] === fetta || m.categoria === fetta)));
}

const moduloSpesa = (q) => `<form data-modulo="spesa" class="campi">
  <label>Importo (€)<input name="importo" inputmode="decimal" required></label>
  <label>Cosa<input name="descrizione"></label>
  ${riquadro("altre-scelte", "Data, conto, categoria", `<label>Data<input type="date" name="data" value="${q.oggi < q.inizio + "-01" ? q.inizio + "-01" : q.oggi}" min="${q.inizio}-01" required></label>
    <label>Conto<select name="conto">${scelte(C.CONTI)}</select></label>
    <label>Categoria<select name="categoria">${scelte(["Automatica", ...Object.keys(C.CATEGORIE)])}</select></label>`)}
  <button>Salva</button></form>`;

function meseInCorso(q) {
  const [resta, alGiorno] = C.disponibile(q.piano, q.movimenti, q.attuale, q.oggi, q.abbonamenti);
  const fette = C.fetteSpendibile(q.piano, q.movimenti, q.attuale, q.abbonamenti);
  if (!fette.some(([n, c]) => n === ui.fetta && c > 0)) ui.fetta = null;
  const fisse = C.scadenze(q.piano, q.movimenti, q.attuale, q.abbonamenti).map(([nome, importo, pagata, annuale]) =>
    `<p>${h(nome)}: ${euro(importo)}${annuale ? " all'anno" : ""} · ${pagata ? "✅ pagata il " + dataIt(pagata) : annuale ? "non ancora quest'anno" : "⏳ da pagare"}</p>`).join("");
  return numero(`Puoi ancora spendere a ${nomeMese(q.attuale)}`, resta, resta < 0 ? "⚠️ le spese superano lo stipendio" : `${euro(alGiorno)} al giorno`) +
    riquadro("spesa", "+ Aggiungi spesa", moduloSpesa(q)) +
    carta("Dove va lo stipendio", grafico(fette, true) + `<div id="dettaglio">${ui.fetta ? dettaglio(q, ui.fetta) : ""}</div>`) +
    riquadro("fisse", "Affitto e abbonamenti", fisse);
}

// --- Storico: i mesi passati ----------------------------------------------------
function storico(q) {
  const scelto = q.mesi.includes(ui.mese) ? ui.mese : q.mesi.filter((m) => m <= q.attuale).at(-1);
  if (!scelto) return carta("", `<p class="nota">Lo storico parte da ${nomeMese(q.inizio)}: ancora niente da mostrare.</p>`);
  const [mesi, serie] = C.andamento(q.movimenti);
  const [perVoce, perCategoria] = C.spesoDelMese(q.movimenti, scelto);
  const speso = Object.entries(perVoce).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0) + perCategoria["Da classificare"];
  const anno = scelto.slice(0, 4);
  const [extra, righeExtra] = C.extraAnno(q.movimenti, anno);
  return (mesi.length ? carta("Speso negli ultimi mesi", colonne(mesi.map(meseCorto), serie, euro)) : "") +
    carta("", `<select data-azione="mese" aria-label="Mese">${[...q.mesi].reverse().map((m) =>
        `<option value="${m}" ${m === scelto ? "selected" : ""}>${maiuscola(nomeMese(m))}</option>`).join("")}</select>
      <p>Speso <b>${euro(speso)}</b> · entrate <b>${euro(0 - perCategoria.Entrate)}</b> · da parte <b>${euro(perVoce[C.RISPARMIO])}</b></p>` +
      lista(q.movimenti.filter((m) => m.data.startsWith(scelto)))) +
    riquadro("extra", `Spese extra ${anno}: ${euro(extra)}`, lista(righeExtra));
}

// --- Risparmi: a che punto sei rispetto agli obiettivi --------------------------
function risparmi(q) {
  const obiettivo = q.piano[C.RISPARMIO];
  const messo = (m) => C.messoDaParte(q.movimenti, q.acquisti, m);
  const mesi = [];
  for (let m = q.inizio; m <= q.attuale; m = piuMesi(m, 1)) mesi.push(m);
  const [contanti, investiti] = messo(q.attuale);
  let obiettivi = barra(`In contanti a ${nomeMese(q.attuale)}`, contanti, q.piano.InContanti, COLORE.Risparmi) +
    barra(`Investiti a ${nomeMese(q.attuale)}`, investiti, q.piano.DaInvestire, COLORE.Investimenti) +
    `<p class="nota">La regola: ogni mese il ${q.piano.Quota}% dello stipendio (${euro(obiettivo)}), di cui ${q.piano.QuotaContanti}% in contanti e ${100 - q.piano.QuotaContanti}% investito.</p>`;
  if (mesi.length > 1) obiettivi += barra(`Da ${nomeMese(q.inizio)}`, mesi.reduce((s, m) => s + messo(m)[0] + messo(m)[1], 0), obiettivo * mesi.length, COLORE[C.RISPARMIO]);
  const [medie] = C.mediaMesiPrima(q.movimenti, q.attuale);
  const spesaMedia = Object.entries(medie).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0);
  if (spesaMedia) obiettivi += barra("Fondo di emergenza", q.saldi.Risparmi?.centesimi ?? 0, C.fondoEmergenza(spesaMedia, 6, 0, 0)[0], COLORE.Risparmi) +
    `<p class="nota">6 mesi di spese, il massimo indicato dalla <a href="${CONSOB}" target="_blank" rel="noopener">guida Consob</a>. La tua media: ${euro(spesaMedia)} al mese.</p>`;
  else obiettivi += `<p class="nota">Il fondo di emergenza si calcola dopo il primo mese intero di spese.</p>`;
  const note = { estratto: "", manuale: "", versato: " (solo il versato, non il valore di oggi)" };
  const posti = DA_PARTE.filter((p) => q.saldi[p] || quanto(q, [p])).map((p) =>
    `<p><b>${p}</b>: ${euro(quanto(q, [p]))}<span class="nota">${q.saldi[p] ? ` al ${dataIt(q.saldi[p].data)}${note[q.saldi[p].fonte] ?? ""}` : " dal registro"}</span></p>`).join("");
  return numero("Da parte oggi", quanto(q, DA_PARTE), "risparmi e investimenti") +
    carta("Obiettivi", obiettivi) +
    carta("Dove sono", posti || `<p class="nota">Nessun saldo scritto: lo aggiungi con ⚙.</p>`) +
    carta(`Tutti i tuoi soldi: ${euro(q.soldi.reduce((s, [, c]) => s + c, 0))}`, grafico(q.soldi, false));
}

// --- Investimenti: la parte dei risparmi che hai investito ----------------------
function guidaRevolut() {
  return `<p class="nota">Sono le possibilità, non un consiglio: non sono un consulente abilitato, cosa comprare lo decidi tu.</p>` +
    PRODOTTI.map((p) => riquadro("revolut-" + p.nome, p.nome,
      `<p>${p.cosa}</p><p><b>Come si fa:</b> ${p.come}</p><p><b>Rischio:</b> ${p.rischio}</p><p><b>Costi:</b> ${p.costi}</p>`)).join("");
}

function investimenti(q) {
  const investito = quanto(q, INVESTITI), daParte = quanto(q, DA_PARTE);
  const miei = q.riepilogo.length ? tabella(["Strumento", "Messo", "Vale oggi", "Differenza"], q.riepilogo.map((r) =>
      [h(r.strumento), euro(r.messo), r.valore === null ? "" : euro(r.valore), r.differenza === null ? "" : euro(r.differenza)])) +
    riquadro("valore", "Aggiorna un valore", `<form data-modulo="valore" class="campi"><label>Strumento<select name="strumento">${scelte(q.riepilogo.map((r) => r.strumento))}</select></label>
      <label>Quanto vale oggi (€)<input name="valore" inputmode="decimal" required></label><button>Salva il valore</button></form>`)
    : `<p class="nota">Non hai ancora registrato ordini.</p>`;
  const registro = `<form data-modulo="acquisto" class="campi">
      <label>Data dell'ordine<input type="date" name="data" value="${q.oggi}" required></label>
      <label>Strumento (nome o sigla)<input name="strumento" required></label>
      <label>Tipo<select name="tipo">${scelte(C.TIPI_STRUMENTO)}</select></label>
      <label>Importo (€), vendita con il meno<input name="importo" inputmode="decimal" required></label>
      <label>Commissioni (€)<input name="costi" inputmode="decimal"></label>
      <label>Perché<input name="perche"></label><button>Aggiungi</button></form>`;
  const s = ui.scenario;
  s.alMese ??= q.piano.DaInvestire / 100;
  const campo = (nome, testo) => `<label>${testo}<input type="number" step="any" value="${s[nome]}" data-azione="scenario" data-nome="${nome}"></label>`;
  const versato = Math.round(s.alMese * 100) * s.anni * 12;
  const scenari = `<p class="nota">Sono ipotesi che scegli tu, non previsioni.</p><div class="campi">
    ${campo("alMese", "Al mese (€)")}${campo("anni", "Anni")}${campo("male", "Rendimento annuo se va male (%)")}${campo("medio", "Rendimento annuo di mezzo (%)")}
    ${campo("bene", "Rendimento annuo se va bene (%)")}${campo("costo", "Costo annuo dello strumento (%)")}</div>` +
    tabella(["Scenario", "Versato", "Alla fine"], [["Va male", s.male], ["Di mezzo", s.medio], ["Va bene", s.bene]]
      .map(([nome, r]) => [nome, euro(versato), euro(C.scenarioAccumulo(Math.round(s.alMese * 100), s.anni, r, s.costo))]));
  const soloVersato = INVESTITI.some((p) => q.saldi[p]?.fonte === "versato" && quanto(q, [p]) === q.saldi[p].centesimi && q.saldi[p].centesimi > 0);
  return numero(soloVersato ? "Hai versato" : "Investito oggi", investito, soloVersato ? "il valore di oggi scrivilo con ⚙, in Saldi"
      : daParte ? `il ${Math.round((100 * investito) / daParte)}% di quello che hai da parte` : "lo scrivi con ⚙, in Saldi") +
    carta("Da investire", barra(`A ${nomeMese(q.attuale)}`, C.messoDaParte(q.movimenti, q.acquisti, q.attuale)[1], q.piano.DaInvestire, COLORE.Investimenti) +
      `<p class="nota">Il ${100 - q.piano.QuotaContanti}% di quello che metti da parte.</p>`) +
    carta("I tuoi strumenti", miei + riquadro("registro", "+ Registra un ordine", registro)) +
    carta("Cosa c'è su Revolut", guidaRevolut()) +
    riquadro("scenari", "Quanto può diventare", scenari);
}

// --- Impostazioni (⚙): le cose che si fanno di rado -----------------------------
function impostazioni(q) {
  const rapporto = ui.rapporto ? tabella(["File", "Movimenti", "Conti"], ui.rapporto.map((r) => [h(r.file), r.movimenti, r.conti])) : "";
  const estratti = `<p class="nota">Il PDF si legge qui sul dispositivo.</p>
    <label class="bottone">Scegli i PDF<input type="file" accept="application/pdf" multiple data-azione="importa" hidden></label>${rapporto}`;

  const campi = ["Stipendio", "Affitto", "Casa", "Macchina", ...q.abbonamenti.map((a) => a.nome), "Mediche", "Altro"];
  const conti = C.divisioneConti(q.piano, q.abbonamenti);
  const annuali = new Set(q.abbonamenti.filter((a) => a.annuale).map((a) => a.nome));
  const piano = (q.meseLetto ? `<p class="nota">Vale la cifra scritta qui. Ultimo stipendio letto su BPER: ${euro(q.letto)} (${nomeMese(q.meseLetto)}).</p>` : "") +
    `<form data-modulo="piano" class="campi">${campi.map((v) => `<label>${h(v)} (€${annuali.has(v) ? " all'anno" : ""})<input name="${h(v)}" inputmode="decimal" value="${(q.piano[v] ?? 0) / 100}"></label>`).join("")}
      <label>Risparmio (% dello stipendio)<input type="number" min="0" max="100" name="Quota" value="${q.piano.Quota}"></label><label>di cui in contanti (%), il resto si investe<input type="number" min="0" max="100" name="QuotaContanti" value="${q.piano.QuotaContanti}"></label><button>Salva il piano</button></form>
    <p>Da spostare su Revolut: <b>${euro(conti.suRevolut)}</b></p>${conti.nonAssegnato < 0 ? `<p class="allarme">Il piano supera lo stipendio di ${euro(-conti.nonAssegnato)}</p>` : ""}`;

  const saldi = `<form data-modulo="saldo" class="campi"><label>Dove<select name="conto">${scelte(C.POSTI)}</select></label>
    <label>Quanto c'è oggi (€)<input name="quanto" inputmode="decimal" required></label><button>Salva il saldo</button></form>`;

  const frequenti = C.descrizioniFrequenti(q.movimenti);
  const categorie = `<form data-modulo="regola" class="campi"><label>Se la descrizione contiene<input name="parola" required></label>
      <label>allora la categoria è<select name="categoria">${scelte(Object.keys(C.CATEGORIE))}</select></label><button>Aggiungi la regola</button></form>` +
    (frequenti.length ? `<h2>Senza categoria, le più frequenti</h2>` + frequenti.map(([d, n]) => `<div class="movimento"><div><b>${h(d)}</b><span class="nota">${n} volte</span></div>
      <select data-azione="frequente" data-parola="${h(d)}" aria-label="Categoria">${scelte(Object.keys(C.CATEGORIE), "Da classificare")}</select></div>`).join("") : "") +
    riquadro("tutte-regole", `Tutte le regole (${dati.regole.length})`, tabella(["Parola", "Categoria", ""], dati.regole.map((r) =>
      [h(r.parola), h(r.categoria), `<button class="leggero" data-azione="elimina" data-raccolta="regole" data-id="${h(r.id)}">${ui.conferma === r.id ? "Confermi?" : "Elimina"}</button>`])));

  const abbonamenti = q.abbonamenti.map((a) => `<div class="movimento"><div><b>${h(a.nome)}</b><span class="nota">riconosciuto da: ${h(a.parole.join(", "))} · esce da ${h(a.conto)}${a.annuale ? " · una volta l'anno" : ""}</span></div>
      <button class="leggero" data-azione="via-abbonamento" data-nome="${h(a.nome)}">${ui.conferma === "a:" + a.nome ? "Confermi?" : "Elimina"}</button></div>`).join("") +
    `<form data-modulo="abbonamento" class="campi"><label>Nome<input name="nome" required></label><label>Parole nell'estratto, separate da virgole<input name="parole"></label>
      <label>Esce da<select name="conto">${scelte(["Revolut", "BPER"])}</select></label><label>Si paga<select name="cadenza">${scelte(["ogni mese", "ogni anno"])}</select></label><button>Aggiungi abbonamento</button></form>`;

  const nomi = `<form data-modulo="altro" class="campi"><label>Il tuo nome come compare negli estratti (uno per riga), per riconoscere i giroconti
    <textarea name="nomi" rows="3">${h((dati.impostazioni.mieiNomi ?? []).join("\n"))}</textarea></label>
    <label>Primo mese da contare<input type="month" name="inizio" value="${dati.impostazioni.inizio ?? ""}"></label><button>Salva</button></form>`;

  const copia = `<p class="nota">La copia è un file con tutti i tuoi dati: tienila in un posto sicuro.</p>
    <p><button data-azione="scarica">Scarica una copia</button></p>
    <label class="bottone leggero">Carica una copia<input type="file" accept="application/json" data-azione="carica" hidden></label>
    <p>${h(utente.email)}</p><button class="leggero" data-azione="esci">${ui.conferma === "esci" ? "Confermi? Toglie i dati da questo dispositivo" : "Esci"}</button>`;

  return riquadro("importa", "Importa estratti (PDF)", estratti) + riquadro("piano", "Stipendio e piano", piano) +
    riquadro("saldi", "Saldi di oggi", saldi) + riquadro("categorie", "Categorie automatiche", categorie) +
    riquadro("abbonamenti", "Abbonamenti", abbonamenti) + riquadro("nomi", "Nome e primo mese", nomi) +
    riquadro("copia", "Copia dei dati e accesso", copia);
}

// --- la pagina intera ---------------------------------------------------------------
const SCHEDE = [["mese", "Mese", meseInCorso], ["storico", "Storico", storico], ["risparmi", "Risparmi", risparmi], ["investimenti", "Investimenti", investimenti]];

function disegna() {
  if (!dati) return;
  const q = quadro();
  // si ricorda quello che stavi scrivendo, per rimetterlo dopo il ridisegno
  const toccato = (e) => e.tagName === "SELECT" ? !e.options[e.selectedIndex]?.defaultSelected : e.value !== e.defaultValue;
  const scritti = [...radice.querySelectorAll("form [name]")].filter((e) => toccato(e) || e === document.activeElement)
    .map((e) => [e.form.dataset.modulo, e.name, e.value]);
  const attivo = document.activeElement?.name && [document.activeElement.form?.dataset.modulo, document.activeElement.name];
  const rete = !navigator.onLine ? "senza rete: salvato qui" : stato.pendente ? "invio in corso" : stato.daCache ? "copia sul dispositivo" : "allineato";
  const [, titolo, vista] = SCHEDE.find(([id]) => id === ui.scheda) ?? ["impostazioni", "Impostazioni", impostazioni];
  radice.innerHTML = `<header><h1>${titolo}</h1>
      <span class="stato ${navigator.onLine && !stato.pendente ? "ok" : ""}">${archivio.prova ? "prova" : rete}</span>
      <button class="ingranaggio" data-azione="scheda" data-nome="impostazioni" aria-label="Impostazioni">⚙</button></header>
    ${ui.avviso ? `<p class="avviso" data-azione="chiudi-avviso">${h(ui.avviso)} ✕</p>` : ""}
    <main>${vista(q)}</main>
    <nav class="schede">${SCHEDE.map(([id, nome]) => `<button data-azione="scheda" data-nome="${id}" class="${ui.scheda === id ? "attivo" : ""}">${nome}</button>`).join("")}</nav>`;
  for (const [modulo, nome, valore] of scritti) {
    const campo = radice.querySelector(`form[data-modulo="${modulo}"] [name="${CSS.escape(nome)}"]`);
    if (campo) campo.value = valore;
  }
  if (attivo) radice.querySelector(`form[data-modulo="${attivo[0]}"] [name="${CSS.escape(attivo[1])}"]`)?.focus();
}

// --- azioni -------------------------------------------------------------------------
const scrivi = (operazioni) => archivio.scrivi(operazioni, (e) => {
  console.error(e);
  ui.avviso = "Una modifica non è stata accettata: ce n'era una più recente, o non hai il permesso.";
  disegna();
});
const salva = (raccolta, id, contenuto) => scrivi([{ raccolta, id, dati: contenuto }]);
const senzaId = ({ id, ...resto }) => resto;

// una regola nuova vale anche per i movimenti ancora da classificare
function nuovaRegola(parola, categoria) {
  const regola = { parola, categoria };
  const regole = [...dati.regole, regola];
  scrivi([{ raccolta: "regole", id: idNuovo(), dati: regola },
    ...dati.movimenti.filter((m) => m.categoria === "Da classificare" && C.categoriaDaRegole(m.descrizione, regole) !== "Da classificare")
      .map((m) => ({ raccolta: "movimenti", id: m.id, dati: { ...senzaId(m), categoria: C.categoriaDaRegole(m.descrizione, regole) } }))]);
}

async function importaPdf(file) {
  const rapporto = [], operazioni = [];
  let movimenti = dati.movimenti;
  for (const f of file) {
    const letto = leggiEstratto(await righeDaPdf(new Uint8Array(await f.arrayBuffer())));
    if (!letto) { rapporto.push({ file: f.name, movimenti: 0, conti: "formato sconosciuto" }); continue; }
    rapporto.push({ file: f.name, movimenti: letto.movimenti.length, conti: letto.torna ? "tornano" : "NON TORNANO" });
    const { scrivi: nuovi, togli } = unisci(movimenti, letto.movimenti, f.name, dati.impostazioni.mieiNomi ?? [], dati.regole);
    const via = new Set([...togli, ...nuovi.map((m) => m.id)]);
    movimenti = movimenti.filter((m) => !via.has(m.id)).concat(nuovi);
    operazioni.push(...togli.map((id) => ({ raccolta: "movimenti", id, elimina: true })),
      ...nuovi.map((m) => ({ raccolta: "movimenti", id: m.id, dati: senzaId(m) })),
      ...letto.saldi.map((s) => ({ raccolta: "saldi", id: `${s.conto}|${s.data}|${s.fonte}`, dati: s })));
  }
  ui.rapporto = rapporto;
  // se lo stesso documento compare due volte (estratti che si sovrappongono) vale l'ultimo
  scrivi([...new Map(operazioni.map((o) => [o.raccolta + o.id, o])).values()]);
  disegna();
}

function scaricaCopia() {
  const file = new Blob([JSON.stringify({ versione: 1, ...dati }, null, 1)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `finanze-copia-${giorno()}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
}

async function caricaCopia(file) {
  const copia = JSON.parse(await file.text());
  if (copia.versione !== 1) throw new Error("Questo file non è una copia dell'app.");
  const movimenti = copia.movimenti.map((m) => m.origine === "manuale" ? { ...m, id: m.id ?? idNuovo() } : { ...m, descrizione: pulisci(m.descrizione) });
  const importati = movimenti.filter((m) => m.origine !== "manuale");
  const tutti = [...movimenti.filter((m) => m.origine === "manuale"), ...importati.every((m) => m.id) ? importati : conNomi(importati)];
  const operazioni = [
    ...tutti.map((m) => ["movimenti", m.id, senzaId(m)]),
    ...(copia.regole ?? []).map((r) => ["regole", r.id ?? `r-${r.parola.toLowerCase().replaceAll("/", "_")}`, senzaId(r)]),
    ...(copia.saldi ?? []).map((s) => ["saldi", s.id ?? `${s.conto}|${s.data}|${s.fonte}`, senzaId(s)]),
    ...(copia.acquisti ?? []).map((a) => ["acquisti", a.id ?? idNuovo(), senzaId(a)]),
    ...(copia.valori ?? []).map((v) => ["valori", v.id ?? idNuovo(), senzaId(v)]),
    ["stato", "piano", copia.piano ?? {}], ["stato", "impostazioni", copia.impostazioni ?? {}],
  ].map(([raccolta, id, contenuto]) => ({ raccolta, id, dati: contenuto }));
  scrivi(operazioni);
  ui.avviso = `Copia caricata: ${tutti.length} movimenti.`;
  disegna();
}

const moduli = {
  spesa(v) {
    const importo = centesimi(v.importo);
    if (!importo) throw new Error("Scrivi un importo.");
    // scritta a mano contano anche i nomi degli abbonamenti e "affitto": se no quell'importo si conta due volte
    const nomi = (dati.impostazioni.abbonamenti ?? []).flatMap((a) => a.parole.map((parola) => ({ parola, categoria: "Abbonamenti" })));
    const regole = [{ parola: "affitto", categoria: "Affitto" }, { parola: "risparmi", categoria: "Risparmio" },
      { parola: "investi", categoria: "Investimenti" }, ...nomi, ...dati.regole];
    const categoria = v.categoria === "Automatica" ? C.categoriaDaRegole(v.descrizione, regole) : v.categoria;
    salva("movimenti", idNuovo(), { data: v.data, centesimi: importo, descrizione: v.descrizione, conto: v.conto, categoria, origine: "manuale" });
    ui.mese = v.data.slice(0, 7);
    ui.aperti.delete("spesa");
    const { attuale } = quadro();
    ui.avviso = `Salvata: ${euro(importo)}, ${categoria === "Da classificare" ? "senza categoria" : categoria}.` +
      (ui.mese === attuale ? "" : ` È di ${nomeMese(ui.mese)}: il conto di ${nomeMese(attuale)} non cambia.`);
  },
  regola(v) { if (v.parola.trim()) nuovaRegola(v.parola.trim(), v.categoria); },
  piano(v) {
    const nuovo = {};
    for (const [nome, testo] of Object.entries(v)) nuovo[nome] = nome.startsWith("Quota") ? Number(testo) : centesimi(testo) ?? 0;
    if (nuovo.Stipendio === C.stipendioLetto(dati.movimenti)[0]) delete nuovo.Stipendio;   // resta quello letto
    salva("stato", "piano", nuovo);
    ui.avviso = "Piano salvato.";
  },
  saldo(v) {
    const quanto = centesimi(v.quanto);
    if (quanto === null) throw new Error("Scrivi un importo.");
    salva("saldi", `${v.conto}|${giorno()}|manuale`, { conto: v.conto, data: giorno(), centesimi: quanto, fonte: "manuale" });
    ui.avviso = `Saldo di ${v.conto} salvato.`;
  },
  abbonamento(v) {
    const nome = v.nome.trim();
    const parole = v.parole.split(",").map((p) => p.trim()).filter(Boolean);
    const altri = (dati.impostazioni.abbonamenti ?? []).filter((a) => a.nome !== nome);
    salva("stato", "impostazioni", { ...dati.impostazioni, abbonamenti: [...altri, { nome, parole: parole.length ? parole : [nome], conto: v.conto, annuale: v.cadenza === "ogni anno" }] });
  },
  altro(v) {
    const impostazioni = { ...dati.impostazioni, mieiNomi: v.nomi.split("\n").map((n) => n.trim()).filter(Boolean) };
    if (v.inizio) impostazioni.inizio = v.inizio;
    salva("stato", "impostazioni", impostazioni);
    ui.avviso = "Salvato.";
  },
  acquisto(v) {
    const importo = centesimi(v.importo);
    if (!importo || !v.strumento.trim()) throw new Error("Servono lo strumento e l'importo.");
    salva("acquisti", idNuovo(), { data: v.data, strumento: v.strumento.trim(), tipo: v.tipo, centesimi: importo, costi: centesimi(v.costi) ?? 0, perche: v.perche });
  },
  valore(v) {
    const valore = centesimi(v.valore);
    if (valore === null) throw new Error("Scrivi un importo.");
    salva("valori", idNuovo(), { strumento: v.strumento, data: giorno(), centesimi: valore });
  },
};

radice.addEventListener("click", (evento) => {
  const e = evento.target.closest("[data-azione]");
  if (!e || e.matches("select, input")) return;
  const { azione, nome, id, raccolta } = e.dataset;
  const conferma = (chiave, fai) => {             // le cancellazioni chiedono due tocchi
    if (ui.conferma === chiave) { ui.conferma = null; fai(); } else ui.conferma = chiave;
  };
  if (azione === "accedi") return void archivio.accedi().catch((err) => alertIn(err.message));
  if (azione === "scheda") { ui.scheda = nome; ui.conferma = null; ui.avviso = ""; window.scrollTo(0, 0); }
  else if (azione === "fetta") ui.fetta = nome;
  else if (azione === "chiudi-avviso") ui.avviso = "";
  else if (azione === "scarica") return void scaricaCopia();
  else if (azione === "elimina") conferma(id, () => scrivi([{ raccolta, id, elimina: true }]));
  else if (azione === "via-abbonamento") conferma("a:" + nome, () => salva("stato", "impostazioni",
    { ...dati.impostazioni, abbonamenti: dati.impostazioni.abbonamenti.filter((a) => a.nome !== nome) }));
  else if (azione === "esci") conferma("esci", () => archivio.esci());
  else return;
  disegna();
  if (azione === "fetta") document.getElementById("dettaglio")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
});

radice.addEventListener("change", (evento) => {
  const e = evento.target, { azione, id, nome, parola } = e.dataset;
  if (!azione) return;
  const fallito = (err) => { ui.avviso = err.message; disegna(); };
  if (azione === "importa") return void importaPdf([...e.files]).catch(fallito);
  if (azione === "carica") return void caricaCopia(e.files[0]).catch(fallito);
  if (azione === "mese") ui.mese = e.value;
  if (azione === "scenario") ui.scenario[nome] = Number(e.value);
  if (azione === "categoria") salva("movimenti", id, { ...senzaId(dati.movimenti.find((m) => m.id === id)), categoria: e.value });
  if (azione === "frequente") nuovaRegola(parola, e.value);
  disegna();
});

radice.addEventListener("submit", (evento) => {
  evento.preventDefault();
  const modulo = evento.target;
  try {
    moduli[modulo.dataset.modulo](Object.fromEntries(new FormData(modulo)));
    modulo.remove();                               // così il ridisegno lo ripropone vuoto
  } catch (err) { ui.avviso = err.message; }
  disegna();
});

radice.addEventListener("toggle", (e) => { ui.aperti[e.target.open ? "add" : "delete"](e.target.dataset.id); }, true);
window.addEventListener("online", disegna);
window.addEventListener("offline", disegna);

// --- avvio ------------------------------------------------------------------------------
function alertIn(testo) {
  radice.insertAdjacentHTML("beforeend", `<p class="allarme">${h(testo)}</p>`);
}

async function avvia() {
  const prova = new URLSearchParams(location.search).has("prova");
  if (!prova && !config) { radice.innerHTML = `<p class="avviso">L'app non è ancora collegata al suo archivio.</p>`; return; }
  radice.innerHTML = `<p class="nota">Apro…</p>`;
  archivio = await apriArchivio(prova, config);
  archivio.ascoltaUtente((u) => {
    utente = u;
    if (!u) {
      radice.innerHTML = `<div class="ingresso"><img src="icone/icona.svg" alt="" width="96"><h1>Le mie finanze</h1>
        <button data-azione="accedi">Entra con Google</button><p class="nota">La prima volta serve la rete.</p></div>`;
      return;
    }
    radice.innerHTML = `<p class="nota">Apro i tuoi dati…</p>`;
    let inArrivo = false;
    archivio.ascolta((nuovi, s) => {
        dati = nuovi; stato = s;
        if (inArrivo) return;
        inArrivo = true;                 // tante scritture di fila: si ridisegna una volta sola
        setTimeout(() => { inArrivo = false; disegna(); }, 30);
      },
      (err) => { radice.innerHTML = `<p class="allarme">Non riesco a leggere i dati: ${h(err.message)}</p>`; });
  });
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
avvia().catch((e) => { radice.innerHTML = `<p class="allarme">L'app non si è aperta: ${h(e.message)}</p>`; });
