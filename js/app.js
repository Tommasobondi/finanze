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
const FETTE_RISPARMIO = [C.RISPARMIO, "Risparmi", "Investimenti", "Cripto"];
const radice = document.getElementById("app");
const euro = C.formatoEuro;

let archivio, dati = null, stato = {}, utente;
const ui = { scheda: "home", mese: null, fetta: null, sotto: "movimenti", anno: null, rapporto: null,
             conferma: null, volte: 6, aperti: new Set(), avviso: "",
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
const misura = (nome, valore) => `<div class="carta misura"><span>${nome}</span><strong>${valore}</strong></div>`;
const riquadro = (id, titolo, dentro) => `<details data-id="${id}" ${ui.aperti.has(id) ? "open" : ""}><summary>${titolo}</summary>${dentro}</details>`;
const tabella = (testate, righe) => `<div class="scorri"><table><thead><tr>${testate.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
  <tbody>${righe.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

function tabellaMovimenti(righe) {
  if (!righe.length) return `<p class="nota">Nessun movimento.</p>`;
  return tabella(["Data", "Descrizione", "Importo", "Conto"], [...righe].sort((a, b) => b.data.localeCompare(a.data))
    .map((m) => [dataIt(m.data), h(m.descrizione.split(" | ")[0]), euro(m.centesimi), h(m.conto)]));
}

// --- quello che si ricava dai dati --------------------------------------------
function quadro() {
  const oggi = giorno();
  const abbonamenti = dati.impostazioni.abbonamenti ?? [];
  const inizio = dati.impostazioni.inizio ?? oggi.slice(0, 7);
  const attuale = oggi.slice(0, 7) > inizio ? oggi.slice(0, 7) : inizio;
  const mesi = new Set(dati.movimenti.map((m) => m.data.slice(0, 7)));
  for (let m = inizio; m <= piuMesi(attuale, 2); m = piuMesi(m, 1)) mesi.add(m);
  const mese = ui.mese ?? attuale;                 // finché non scegli, il mese in corso
  const [letto, meseLetto] = C.stipendioLetto(dati.movimenti);
  const piano = C.pianoCompleto(dati.piano, letto, abbonamenti);
  const saldi = C.saldiPiuRecenti(dati.saldi);
  const riepilogo = C.riepilogoInvestimenti(dati.acquisti, dati.valori);
  return { oggi, abbonamenti, mesi: [...mesi].sort(), mese, letto, meseLetto, piano, saldi, riepilogo,
           movimenti: dati.movimenti, aperto: mese >= oggi.slice(0, 7) };
}

// --- Home ---------------------------------------------------------------------
function legenda(fette) {
  return `<div class="legenda">${fette.filter(([, c]) => c > 0).map(([n, c]) =>
    `<button data-azione="fetta" data-nome="${n}"><i style="background:${COLORE[n]}"></i>${n}<b>${euro(c)}</b></button>`).join("")}</div>`;
}

function cartaTorta(titolo, fette, fuori = []) {
  const totale = fette.filter(([n]) => !fuori.includes(n)).reduce((s, [, c]) => s + c, 0);
  const dentro = fette.some(([, c]) => c > 0) ? torta(fette, euro) + legenda(fette) : `<p class="nota">Niente da mostrare.</p>`;
  return `<section class="carta"><span class="nota">${titolo}</span><strong class="grande">${euro(totale)}</strong>${dentro}</section>`;
}

function pannelloRisparmi(q) {
  const note = { estratto: "saldo dell'estratto", manuale: "valore scritto da te", versato: "solo versato meno ripreso, non il valore di oggi: scrivilo in Gestisci" };
  const righe = ["Risparmi", "Investimenti", "Cripto"].filter((p) => q.saldi[p]).map((p) =>
    `<p><b>${p}</b>: ${euro(q.saldi[p].centesimi)} al ${dataIt(q.saldi[p].data)} <span class="nota">(${note[q.saldi[p].fonte]})</span></p>`).join("");
  const [perVoce] = C.spesoDelMese(q.movimenti, q.mese);
  const ultimi = q.movimenti.filter((m) => m.categoria === "Risparmio" || m.categoria === "Investimenti").slice(-20);
  return `${righe}<p>In ${nomeMese(q.mese)}: previsto ${euro(q.piano[C.RISPARMIO])} (${q.piano.Quota}% dello stipendio), messo da parte ${euro(perVoce[C.RISPARMIO])}.</p>
    ${riquadro("spostamenti", "Gli ultimi spostamenti verso risparmi e investimenti", tabellaMovimenti(ultimi))}`;
}

function guidaRevolut() {
  return `<p class="nota">Sono le possibilità, non un consiglio: cosa comprare e quanto lo decidi tu.</p>` +
    PRODOTTI.map((p) => riquadro("revolut-" + p.nome, p.nome,
      `<p>${p.cosa}</p><p><b>Come si fa:</b> ${p.come}</p><p><b>Rischio:</b> ${p.rischio}</p><p><b>Costi:</b> ${p.costi}</p>`)).join("");
}

function dettaglio(q, fetta) {
  if (FETTE_RISPARMIO.includes(fetta)) return carta("Dove sono i tuoi risparmi", pannelloRisparmi(q) + "<h2>Come investire con Revolut</h2>" + guidaRevolut());
  if (C.POSTI.includes(fetta)) {
    const s = q.saldi[fetta];
    return carta(fetta, (s ? `<p>${euro(s.centesimi)} al ${dataIt(s.data)}</p>` : `<p class="nota">Saldo non ancora scritto: lo aggiungi in Gestisci.</p>`) +
      tabellaMovimenti(q.movimenti.filter((m) => m.conto === fetta && m.data.startsWith(q.mese))));
  }
  if (fetta === "Libero") return carta("", "<p>È la parte dello stipendio che il piano non ha ancora assegnato.</p>");
  let testa = "";
  if (C.VOCI_FISSE.includes(fetta)) testa = `<p>Nel piano: ${euro(q.piano[fetta] ?? 0)} al mese.</p>`;
  if (fetta === "Abbonamenti") testa += `<ul>${q.abbonamenti.map((a) => `<li>${h(a.nome)}: ${euro(q.piano[a.nome] ?? 0)}</li>`).join("")}</ul>`;
  return carta(`${fetta} - ${nomeMese(q.mese)}`, testa + tabellaMovimenti(q.movimenti.filter((m) =>
    m.data.startsWith(q.mese) && (C.CATEGORIE[m.categoria] === fetta || m.categoria === fetta))));
}

function barra(nome, speso, previsto) {
  if (!previsto) return `<p>${nome}: ${euro(speso)} <span class="nota">(nessun limite: lo imposti in Gestisci)</span></p>`;
  const quota = Math.min(Math.max(speso / previsto, 0), 1) * 100;
  return `<div class="barra"><span>${nome}: ${euro(speso)} di ${euro(previsto)}${speso > previsto ? " ⚠️ superato" : ""}</span>
    <div><i style="width:${quota}%;background:${speso > previsto ? "#d64545" : COLORE[nome]}"></i></div></div>`;
}

function home(q) {
  const [perVoce, perCategoria] = C.spesoDelMese(q.movimenti, q.mese);
  let testa;
  if (q.aperto) {
    const [resta, alGiorno] = C.disponibile(q.piano, q.movimenti, q.mese, q.oggi);
    testa = `<div class="tre">${misura("Puoi ancora spendere", euro(resta))}${misura("Al giorno", euro(alGiorno))}${misura("Da mettere da parte", euro(q.piano[C.RISPARMIO]))}</div>
      <p class="nota">Stipendio ${euro(q.piano.Stipendio)}, meno spese fisse, risparmio (${q.piano.Quota}%) e quello che hai già speso nel mese, extra comprese.</p>
      ${resta < 0 ? `<p class="allarme">Le spese fisse, il risparmio e quanto speso superano lo stipendio.</p>` : ""}`;
  } else {
    const speso = Object.entries(perVoce).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0);
    testa = `<div class="tre">${misura("Speso", euro(speso + perCategoria["Da classificare"]))}${misura("Entrate", euro(-perCategoria.Entrate))}${misura("Messo da parte", euro(perVoce[C.RISPARMIO]))}</div>`;
  }
  const patrimonio = C.fettePatrimonio(q.saldi, q.riepilogo.reduce((s, r) => s + (r.valore ?? 0), 0));
  const fette = C.fetteMese(q.piano, q.movimenti, q.mese, q.oggi);
  const opzioni = [...new Set([...fette, ...patrimonio].filter(([, c]) => c > 0).map(([n]) => n).concat(C.RISPARMIO))];
  if (!opzioni.includes(ui.fetta)) ui.fetta = null;
  const scadenze = C.scadenze(q.piano, q.movimenti, q.mese, q.abbonamenti).map(([nome, importo, pagata]) =>
    `<p>${h(nome)}: ${euro(importo)} · ${pagata ? "✅ pagata il " + dataIt(pagata) : q.aperto ? "⏳ da pagare" : "non trovata"}</p>`).join("");
  const [righe, categorie] = C.resoconto(q.piano, q.movimenti, q.mese, q.oggi);
  return `${testa}
    <div class="due">${cartaTorta("Patrimonio totale", patrimonio)}
      ${cartaTorta(`Spese di ${nomeMese(q.mese)}${q.aperto ? " (piano e previsione)" : ""}`, fette, ["Libero", C.RISPARMIO])}</div>
    <div id="dettaglio">${ui.fetta ? dettaglio(q, ui.fetta) : `<p class="nota">Tocca una fetta o una voce per vedere il dettaglio.</p>`}</div>
    <div class="due">${carta("Affitto e abbonamenti", scadenze)}
      ${carta("Quanto hai speso", ["Casa", "Macchina", "Mediche", "Altro"].map((v) => barra(v, perVoce[v], q.piano[v] ?? 0)).join("") +
        (perCategoria["Da classificare"] > 0 ? `<p>Senza categoria: ${euro(perCategoria["Da classificare"])}</p>` : "") +
        `<p>Spese extra nel ${q.mese.slice(0, 4)} (conto annuale): <b>${euro(C.extraAnno(q.movimenti, q.mese.slice(0, 4))[0])}</b></p>`)}</div>
    ${riquadro("previsto", "Previsto e speso", tabella(["Voce", "Previsto", "Speso", "Resta", "A fine mese"],
        righe.map((r) => [r.voce, euro(r.previsto), euro(r.speso), euro(r.resta), euro(r.previsione)])) +
      `<p>Entrate del mese: ${euro(-categorie.Entrate)}</p><p>Spese extra del mese, fuori dal piano: ${euro(categorie[C.ANNUALE])}</p>` +
      righe.filter((r) => r.previsto && r.previsione > r.previsto).map((r) => `<p class="allarme">${r.voce}: di questo passo superi il previsto di ${euro(r.previsione - r.previsto)}</p>`).join(""))}`;
}

// --- Spese ----------------------------------------------------------------------
function spese(q) {
  const [mesi, serie] = C.andamento(q.movimenti);
  let testa = `<p class="nota">Importa gli estratti in Gestisci.</p>`;
  if (mesi.length) {
    const ultimi = mesi.slice(-3);
    testa = carta("Speso negli ultimi mesi completi", colonne(mesi.map(meseCorto), serie, euro)) +
      carta(`Dove spendi di più <span class="nota">(${ultimi.map(nomeMese).join(", ")})</span>`,
        tabella(["Descrizione", "Totale", "Volte"], C.doveSpendi(q.movimenti, ultimi).map(([d, c, n]) => [h(d), euro(c), n])));
  }
  const anni = [...new Set(q.movimenti.map((m) => m.data.slice(0, 4)).concat(q.mese.slice(0, 4)))].sort().reverse();
  const anno = anni.includes(ui.anno) ? ui.anno : q.mese.slice(0, 4);
  const [totale, righe] = C.extraAnno(q.movimenti, anno);
  return testa + carta("Spese extra (istituzioni, professionisti)",
    `<label>Anno <select data-azione="anno">${scelte(anni, anno)}</select></label><strong class="grande">${euro(totale)}</strong>${tabellaMovimenti(righe)}`);
}

// --- Investimenti -----------------------------------------------------------------
function investimenti(q) {
  const [medie, mesiMedie] = C.mediaMesiPrima(q.movimenti, q.mese);
  const spesaMedia = Object.entries(medie).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0);
  let pagina = `<p class="avviso">Qui trovi riferimenti generali e conti sui tuoi numeri. Cosa comprare non te lo dico: non sono un consulente abilitato.</p>`;

  let fondo = `<p class="nota">Servono gli estratti di almeno un mese.</p>`;
  if (spesaMedia) {
    const gia = q.saldi.Risparmi?.centesimi ?? 0;
    const [obiettivo, manca, quanti] = C.fondoEmergenza(spesaMedia, ui.volte, gia, q.piano[C.RISPARMIO]);
    fondo = `<label>Mesi di spese da tenere da parte: <b>${ui.volte}</b><input type="range" min="1" max="6" value="${ui.volte}" data-azione="volte"></label>
      <div class="barra"><span>${euro(gia)} nel deposito, obiettivo ${euro(obiettivo)}</span><div><i style="width:${Math.min(gia / obiettivo, 1) * 100}%;background:#00b894"></i></div></div>
      ${manca && quanti ? `<p>Mettendo ${euro(q.piano[C.RISPARMIO])} al mese nel deposito ci arrivi in ${quanti} mesi.</p>` : ""}
      <p class="nota">La <a href="${CONSOB}" target="_blank" rel="noopener">guida Consob</a> suggerisce un fondo emergenze fino a 6 volte le spese medie mensili.
      Spesa media usata: ${euro(spesaMedia)} (${mesiMedie.map(nomeMese).join(", ")}), anche quelle senza categoria, senza le spese extra annuali.</p>`;
  }
  pagina += carta("1. Il fondo di emergenza", fondo);

  if (spesaMedia && q.piano.Stipendio) {
    const gruppi = C.regola503020(medie, q.piano.Stipendio);
    pagina += carta("2. Le tue spese con la regola 50-30-20",
      tabella(["Gruppo", "Tu al mese", "Tu", "Guida Consob"], gruppi.map((r) => [r.gruppo, euro(r.centesimi), r.percento + "%", r.consob ? r.consob + "%" : ""])) +
      (gruppi.at(-1).centesimi < 0 ? `<p class="allarme">In quei mesi è uscito in media più dell'ultimo stipendio.</p>` : "") +
      (gruppi[2].percento >= 10 ? `<p>Il ${gruppi[2].percento}% è senza categoria: assegnalo in Gestisci, Regole, per avere numeri affidabili.</p>` : "") +
      `<p class="nota">Regola riportata dalla <a href="${CONSOB}" target="_blank" rel="noopener">guida Consob</a>: 50% necessità, 30% desideri, 20% risparmio o debiti.
       Ho contato come necessità affitto, casa (col supermercato), macchina, abbonamenti e mediche, come desideri la voce Altro.</p>`);
  }
  pagina += carta("3. Dove sono i soldi da parte", pannelloRisparmi(q)) + carta("Come si fa con Revolut", guidaRevolut());

  const s = ui.scenario;
  s.alMese ??= q.piano[C.RISPARMIO] / 100;
  const campo = (nome, testo) => `<label>${testo}<input type="number" step="any" value="${s[nome]}" data-azione="scenario" data-nome="${nome}"></label>`;
  const versato = Math.round(s.alMese * 100) * s.anni * 12;
  pagina += riquadro("scenari", "Quanto può diventare (scenari)", `<p class="nota">Sono ipotesi che scegli tu, non previsioni.</p><div class="campi">
    ${campo("alMese", "Al mese (€)")}${campo("anni", "Anni")}${campo("male", "Rendimento annuo se va male (%)")}${campo("medio", "Rendimento annuo di mezzo (%)")}
    ${campo("bene", "Rendimento annuo se va bene (%)")}${campo("costo", "Costo annuo dello strumento (%)")}</div>` +
    tabella(["Scenario", "Versato", "Alla fine"], [["Va male", s.male], ["Di mezzo", s.medio], ["Va bene", s.bene]]
      .map(([nome, r]) => [nome, euro(versato), euro(C.scenarioAccumulo(Math.round(s.alMese * 100), s.anni, r, s.costo))])));

  const registro = `<form data-modulo="acquisto" class="campi">
      <label>Data dell'ordine<input type="date" name="data" value="${q.oggi}" required></label>
      <label>Strumento (nome o sigla)<input name="strumento" required></label>
      <label>Tipo<select name="tipo">${scelte(C.TIPI_STRUMENTO)}</select></label>
      <label>Importo (€), vendita con il meno<input name="importo" inputmode="decimal" required></label>
      <label>Commissioni (€)<input name="costi" inputmode="decimal"></label>
      <label>Perché<input name="perche"></label><button>Aggiungi al registro</button></form>` +
    (q.riepilogo.length ? tabella(["Strumento", "Tipo", "Messo", "Vale oggi", "Differenza"], q.riepilogo.map((r) =>
        [h(r.strumento), r.tipo, euro(r.messo), r.valore === null ? "" : euro(r.valore), r.differenza === null ? "" : euro(r.differenza)])) +
      `<form data-modulo="valore" class="campi"><label>Aggiorna il valore di<select name="strumento">${scelte(q.riepilogo.map((r) => r.strumento))}</select></label>
       <label>Quanto vale oggi (€)<input name="valore" inputmode="decimal" required></label><button>Salva il valore</button></form>` : "");
  return pagina + riquadro("registro", "Il registro dei tuoi ordini", registro);
}

// --- Gestisci ---------------------------------------------------------------------
function gestisciMovimenti(q) {
  const delMese = q.movimenti.filter((m) => m.data.startsWith(q.mese)).reverse();
  const predefinito = q.oggi.startsWith(q.mese) ? q.oggi : q.mese + "-01";
  const rapporto = ui.rapporto ? tabella(["File", "Movimenti", "Conti"], ui.rapporto.map((r) => [h(r.file), r.movimenti, r.conti])) : "";
  return carta("Estratti conto", `<p class="nota">Il PDF si legge qui sul dispositivo. Serve la rete la prima volta.</p>
      <label class="bottone">Importa estratti (PDF)<input type="file" accept="application/pdf" multiple data-azione="importa" hidden></label>${rapporto}`) +
    carta("Aggiungi una spesa", `<form data-modulo="spesa" class="campi">
      <label>Data<input type="date" name="data" value="${predefinito}" required></label>
      <label>Importo (€), rimborso con il meno<input name="importo" inputmode="decimal" required></label>
      <label>Descrizione<input name="descrizione"></label>
      <label>Conto<select name="conto">${scelte(C.CONTI)}</select></label>
      <label>Categoria<select name="categoria">${scelte(["Automatica", ...Object.keys(C.CATEGORIE)])}</select></label>
      <button>Aggiungi</button></form>`) +
    carta(`Movimenti di ${nomeMese(q.mese)}`, delMese.length ? delMese.map((m) => `<div class="movimento">
      <div><b>${h(m.descrizione.split(" | ")[0]) || "senza descrizione"}</b><span class="nota">${dataIt(m.data)} · ${h(m.conto)}</span></div>
      <strong>${euro(m.centesimi)}</strong>
      <select data-azione="categoria" data-id="${m.id}" aria-label="Categoria">${scelte(Object.keys(C.CATEGORIE), m.categoria)}</select>
      <button class="leggero" data-azione="elimina" data-raccolta="movimenti" data-id="${m.id}">${ui.conferma === m.id ? "Confermi?" : "Elimina"}</button></div>`).join("")
      : `<p class="nota">Nessuna spesa in questo mese.</p>`);
}

function gestisciRegole(q) {
  const frequenti = C.descrizioniFrequenti(q.movimenti);
  return carta("Nuova regola", `<form data-modulo="regola" class="campi"><label>Se la descrizione contiene<input name="parola" required></label>
      <label>allora la categoria è<select name="categoria">${scelte(Object.keys(C.CATEGORIE))}</select></label><button>Aggiungi la regola</button></form>`) +
    (frequenti.length ? carta("Da classificare, le più frequenti", frequenti.map(([d, n]) => `<div class="movimento"><div><b>${h(d)}</b><span class="nota">${n} volte</span></div>
      <select data-azione="frequente" data-parola="${h(d)}" aria-label="Categoria">${scelte(Object.keys(C.CATEGORIE), "Da classificare")}</select></div>`).join("")) : "") +
    riquadro("regole", `Tutte le regole (${dati.regole.length})`, tabella(["Parola", "Categoria", ""], dati.regole.map((r) =>
      [h(r.parola), h(r.categoria), `<button class="leggero" data-azione="elimina" data-raccolta="regole" data-id="${h(r.id)}">${ui.conferma === r.id ? "Confermi?" : "Elimina"}</button>`])));
}

function gestisciImpostazioni(q) {
  const [medie, usati] = C.mediaMesiPrima(q.movimenti, q.mese);
  const campi = ["Stipendio", "Affitto", "Casa", "Macchina", ...q.abbonamenti.map((a) => a.nome), "Mediche", "Altro"];
  const conti = C.divisioneConti(q.piano, q.abbonamenti);
  return carta("Il piano di ogni mese",
      (q.meseLetto ? `<p class="nota">Ultimo stipendio letto su BPER: ${euro(q.letto)} (${nomeMese(q.meseLetto)}).</p>` : "") +
      (usati.length ? `<p class="nota">Speso in media al mese (${usati.join(", ")}): ${Object.entries(medie).map(([v, c]) => v.toLowerCase() + " " + euro(c)).join(", ")}</p>` : "") +
      `<form data-modulo="piano" class="campi">${campi.map((v) => `<label>${h(v)} (€)<input name="${h(v)}" inputmode="decimal" value="${(q.piano[v] ?? 0) / 100}"></label>`).join("")}
       <label>Risparmio e investimenti (% dello stipendio)<input type="number" min="0" max="100" name="Quota" value="${q.piano.Quota}"></label><button>Salva il piano</button></form>
       <p>Da spostare su Revolut: <b>${euro(conti.suRevolut)}</b></p>${conti.nonAssegnato < 0 ? `<p class="allarme">Il piano supera lo stipendio di ${euro(-conti.nonAssegnato)}</p>` : ""}`) +
    carta("Saldi e valori di oggi", `<form data-modulo="saldo" class="campi"><label>Dove<select name="conto">${scelte(C.POSTI)}</select></label>
      <label>Quanto c'è oggi (€)<input name="quanto" inputmode="decimal" required></label><button>Salva il saldo</button></form>`) +
    carta("Abbonamenti", q.abbonamenti.map((a) => `<div class="movimento"><div><b>${h(a.nome)}</b><span class="nota">riconosciuto da: ${h(a.parole.join(", "))} · esce da ${h(a.conto)}</span></div>
        <button class="leggero" data-azione="via-abbonamento" data-nome="${h(a.nome)}">${ui.conferma === "a:" + a.nome ? "Confermi?" : "Elimina"}</button></div>`).join("") +
      `<form data-modulo="abbonamento" class="campi"><label>Nome<input name="nome" required></label><label>Parole nell'estratto, separate da virgole<input name="parole"></label>
       <label>Esce da<select name="conto">${scelte(["Revolut", "BPER"])}</select></label><button>Aggiungi abbonamento</button></form>`) +
    carta("Altro", `<form data-modulo="altro" class="campi"><label>Il tuo nome come compare negli estratti (uno per riga), per riconoscere i giroconti
      <textarea name="nomi" rows="3">${h((dati.impostazioni.mieiNomi ?? []).join("\n"))}</textarea></label>
      <label>Primo mese da mostrare<input type="month" name="inizio" value="${dati.impostazioni.inizio ?? ""}"></label><button>Salva</button></form>`);
}

function gestisciCopia() {
  return carta("Copia dei dati", `<p class="nota">La copia è un file con tutti i tuoi dati: tienila in un posto sicuro.</p>
      <p><button data-azione="scarica">Scarica una copia</button></p>
      <label class="bottone leggero">Carica una copia<input type="file" accept="application/json" data-azione="carica" hidden></label>`) +
    carta("Accesso", `<p>${h(utente.email)}</p><button class="leggero" data-azione="esci">${ui.conferma === "esci" ? "Confermi? Toglie i dati da questo dispositivo" : "Esci"}</button>`);
}

function gestisci(q) {
  const viste = { movimenti: gestisciMovimenti, regole: gestisciRegole, impostazioni: gestisciImpostazioni, copia: gestisciCopia };
  return `<nav class="sotto">${Object.keys(viste).map((v) => `<button data-azione="sotto" data-nome="${v}" class="${ui.sotto === v ? "attivo" : ""}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</nav>` + viste[ui.sotto](q);
}

// --- la pagina intera ---------------------------------------------------------------
function disegna() {
  if (!dati) return;
  const q = quadro();
  // si ricorda quello che stavi scrivendo, per rimetterlo dopo il ridisegno
  const toccato = (e) => e.tagName === "SELECT" ? !e.options[e.selectedIndex]?.defaultSelected : e.value !== e.defaultValue;
  const scritti = [...radice.querySelectorAll("form [name]")].filter((e) => toccato(e) || e === document.activeElement)
    .map((e) => [e.form.dataset.modulo, e.name, e.value]);
  const attivo = document.activeElement?.name && [document.activeElement.form?.dataset.modulo, document.activeElement.name];
  const viste = { home, spese, investimenti, gestisci };
  const rete = !navigator.onLine ? "senza rete: salvato qui" : stato.pendente ? "invio in corso" : stato.daCache ? "copia sul dispositivo" : "allineato";
  radice.innerHTML = `<header><select data-azione="mese" aria-label="Mese">${q.mesi.map((m) =>
      `<option value="${m}" ${m === q.mese ? "selected" : ""}>${nomeMese(m).replace(/^./, (c) => c.toUpperCase())}</option>`).join("")}</select>
      <span class="stato ${navigator.onLine && !stato.pendente ? "ok" : ""}">${archivio.prova ? "prova" : rete}</span></header>
    ${ui.avviso ? `<p class="avviso" data-azione="chiudi-avviso">${h(ui.avviso)} ✕</p>` : ""}
    <main>${viste[ui.scheda](q)}</main>
    <nav class="schede">${[["home", "Home"], ["spese", "Spese"], ["investimenti", "Investimenti"], ["gestisci", "Gestisci"]].map(([id, nome]) =>
      `<button data-azione="scheda" data-nome="${id}" class="${ui.scheda === id ? "attivo" : ""}">${nome}</button>`).join("")}</nav>`;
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
    const categoria = v.categoria === "Automatica" ? C.categoriaDaRegole(v.descrizione, dati.regole) : v.categoria;
    salva("movimenti", idNuovo(), { data: v.data, centesimi: importo, descrizione: v.descrizione, conto: v.conto, categoria, origine: "manuale" });
    ui.mese = v.data.slice(0, 7);
  },
  regola(v) { if (v.parola.trim()) nuovaRegola(v.parola.trim(), v.categoria); },
  piano(v) {
    const nuovo = {};
    for (const [nome, testo] of Object.entries(v)) nuovo[nome] = nome === "Quota" ? Number(testo) : centesimi(testo) ?? 0;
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
    salva("stato", "impostazioni", { ...dati.impostazioni, abbonamenti: [...altri, { nome, parole: parole.length ? parole : [nome], conto: v.conto }] });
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
  if (azione === "scheda") { ui.scheda = nome; ui.conferma = null; window.scrollTo(0, 0); }
  else if (azione === "sotto") ui.sotto = nome;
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
  if (azione === "anno") ui.anno = e.value;
  if (azione === "volte") ui.volte = Number(e.value);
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
