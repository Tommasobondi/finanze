// Le schermate. Lo schema è semplice: ogni volta che cambiano i dati o la scelta,
// "disegna()" riscrive la pagina; i tocchi si ascoltano tutti in un punto solo.
import * as C from "./calcoli.js";
import { apriArchivio, idNuovo } from "./archivio.js";
import { torta, colonne, COLORE, BLOCCATI } from "./grafici.js";
import { righeDaPdf, leggiEstratto, unisci, conNomi, pulisci } from "./importa.js";
import { config } from "./config.js";

const NOMI_MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const CONSOB = "https://www.consob.it/web/investor-education/la-pianificazione-finanziaria";
const radice = document.getElementById("app");
const euro = C.formatoEuro;

let archivio, dati = null, stato = {}, utente;
const ui = { scheda: "mese", mese: null, fetta: null, rapporto: null, conferma: null, aperti: new Set(), avviso: "" };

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

// dove stanno i soldi investiti: i tipi che offre Revolut
const TIPI = ["ETF", "Azioni", "Obbligazioni", "Robo-Advisor", "Cripto"];
const somma = (numeri) => numeri.reduce((a, b) => a + b, 0);

// --- quello che si ricava dai dati --------------------------------------------
function quadro() {
  const oggi = giorno();
  const abbonamenti = dati.impostazioni.abbonamenti ?? [];
  const inizio = dati.impostazioni.inizio ?? oggi.slice(0, 7);
  const attuale = oggi.slice(0, 7) > inizio ? oggi.slice(0, 7) : inizio;
  // si parte da zero e ci si regola su Revolut: contano i movimenti di Revolut e quelli scritti a mano,
  // dal primo mese in poi. Gli altri (BPER, mesi prima) restano salvati ma non entrano nei conti
  const movimenti = dati.movimenti.filter((m) => m.data.slice(0, 7) >= inizio && (m.conto === "Revolut" || m.origine === "manuale"));
  const acquisti = dati.acquisti.filter((a) => a.data.slice(0, 7) >= inizio);
  const mesi = [...new Set(movimenti.map((m) => m.data.slice(0, 7)))].sort();
  const piano = C.pianoCompleto(dati.piano, abbonamenti);
  // risparmi e investimenti: quanto ci hai messo, e quanto c'è adesso (l'ultimo valore scritto più i versamenti dopo)
  const messo = C.messoInTutto(movimenti, acquisti);
  const [contanti, investiti] = ["Risparmi", "Investimenti"].map((posto, i) => {
    const scritto = C.valoreScritto(dati.saldi, posto, inizio);
    return { scritto, messo: messo[i], adesso: scritto ? scritto.centesimi + C.messoInTutto(movimenti, acquisti, scritto)[i] : messo[i] };
  });
  // i soldi sul conto Revolut: l'ultimo saldo scritto (o letto) meno quello che è uscito dopo.
  // I passaggi tra conto e Pocket non contano: il saldo li comprende tutti e due
  const saldo = C.valoreScritto(dati.saldi, "Revolut", inizio);
  let sulConto = 0;
  if (saldo) {
    const usciti = movimenti.filter((m) => m.conto === "Revolut" && C.dopo(m, saldo) && !/POCKET|ACCREDITA EUR/i.test(m.descrizione));
    // quello segnato in "Ho investito" che i movimenti ancora non mostrano
    const aMano = C.messoInTutto(movimenti, acquisti, saldo)[1] - C.messoInTutto(movimenti, [], saldo)[1];
    sulConto = Math.max(saldo.centesimi - somma(usciti.map((m) => m.centesimi)) - aMano, 0);
  }
  // BPER ed Ethniki: solo l'ultimo saldo scritto (o letto nell'estratto), non entrano in nessun altro conto
  const altri = BLOCCATI.map((banca) => [banca, C.valoreScritto(dati.saldi, banca, inizio)?.centesimi ?? 0]);
  return { oggi, abbonamenti, inizio, attuale, mesi, piano, contanti, investiti, sulConto, altri, movimenti, acquisti };
}

// la data da proporre quando scrivi qualcosa: oggi, ma mai prima del primo mese contato
const dataUtile = (q) => (q.oggi < q.inizio + "-01" ? q.inizio + "-01" : q.oggi);

// il numero grande in cima alla scheda
const numero = (sopra, cifra, sotto) => `<section class="carta numero"><span>${sopra}</span><strong>${euro(cifra)}</strong><span>${sotto}</span></section>`;

function barra(testo, fatto, obiettivo, colore) {
  const quota = obiettivo > 0 ? Math.min(Math.max(fatto / obiettivo, 0), 1) * 100 : 0;
  return `<div class="barra"><span>${testo}: <b>${euro(fatto)}</b> di ${euro(obiettivo)}</span><div><i style="width:${quota}%;background:${colore}"></i></div></div>`;
}

// torta con la sua legenda; con "tocca" le voci aprono il dettaglio.
// La legenda elenca anche le voci a zero quando è tutto vuoto, o se lo chiede "tutte"
function grafico(fette, tocca, tutte = false) {
  const voci = tutte || !fette.some(([, c]) => c > 0) ? fette : fette.filter(([, c]) => c > 0);
  return torta(fette, euro) + `<div class="legenda">${voci.map(([n, c]) =>
    `<button ${tocca ? `data-azione="fetta" data-nome="${n}"` : ""}><i style="background:${COLORE[n]}"></i>${n}${BLOCCATI.includes(n) ? " 🔒" : ""}<b>${euro(c)}</b></button>`).join("")}</div>`;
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
  ${riquadro("altre-scelte", "Data e categoria", `<label>Data<input type="date" name="data" value="${dataUtile(q)}" min="${q.inizio}-01" required></label>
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
  const fette = [["Conto Revolut", q.sulConto], ["Risparmi", q.contanti.adesso], ["Investimenti", q.investiti.adesso], ...q.altri];
  const cima = carta(`Tutti i tuoi soldi: ${euro(somma(fette.map(([, c]) => Math.max(c, 0))))}`, grafico(fette, false, true)) +
    riquadro("conto", "Aggiorna i saldi dei conti", `<form data-modulo="saldo" class="campi">
      <label>Revolut (€)<input name="conto" inputmode="decimal"></label>
      <label>BPER (€)<input name="bper" inputmode="decimal"></label>
      <label>Ethniki (€)<input name="ethniki" inputmode="decimal"></label><button>Salva</button></form>`);
  const scelto = q.mesi.includes(ui.mese) ? ui.mese : q.mesi.filter((m) => m <= q.attuale).at(-1);
  if (!scelto) return cima + carta("", `<p class="nota">Lo storico parte da ${nomeMese(q.inizio)}: ancora niente da mostrare.</p>`);
  const [mesi, serie] = C.andamento(q.movimenti);
  const [perVoce, perCategoria] = C.spesoDelMese(q.movimenti, scelto);
  const speso = Object.entries(perVoce).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0) + perCategoria["Da classificare"];
  const anno = scelto.slice(0, 4);
  const [extra, righeExtra] = C.extraAnno(q.movimenti, anno);
  return cima + (mesi.length ? carta("Speso negli ultimi mesi", colonne(mesi.map(meseCorto), serie, euro)) : "") +
    carta("", `<select data-azione="mese" aria-label="Mese">${[...q.mesi].reverse().map((m) =>
        `<option value="${m}" ${m === scelto ? "selected" : ""}>${maiuscola(nomeMese(m))}</option>`).join("")}</select>
      <p>Speso <b>${euro(speso)}</b> · entrate <b>${euro(0 - perCategoria.Entrate)}</b> · da parte <b>${euro(somma(C.messoDaParte(q.movimenti, q.acquisti, scelto)))}</b></p>` +
      lista(q.movimenti.filter((m) => m.data.startsWith(scelto)))) +
    riquadro("extra", `Spese extra ${anno}: ${euro(extra)}`, lista(righeExtra));
}

// --- Risparmi: quanto hai in tutto e a che punto sei rispetto agli obiettivi ----
function risparmi(q) {
  const obiettivo = q.piano[C.RISPARMIO];
  const mesi = [];
  for (let m = q.inizio; m <= q.attuale; m = piuMesi(m, 1)) mesi.push(m);
  const [contanti, investiti] = C.messoDaParte(q.movimenti, q.acquisti, q.attuale);
  let obiettivi = barra(`In contanti a ${nomeMese(q.attuale)}`, contanti, q.piano.InContanti, COLORE.Risparmi) +
    barra(`Investiti a ${nomeMese(q.attuale)}`, investiti, q.piano.DaInvestire, COLORE.Investimenti) +
    `<p class="nota">La regola: ogni mese il ${q.piano.Quota}% dello stipendio (${euro(obiettivo)}), di cui ${q.piano.QuotaContanti}% in contanti e ${100 - q.piano.QuotaContanti}% investito.</p>`;
  if (mesi.length > 1) obiettivi += barra(`Da ${nomeMese(q.inizio)}`, q.contanti.messo + q.investiti.messo, obiettivo * mesi.length, COLORE[C.RISPARMIO]);
  const [medie] = C.mediaMesiPrima(q.movimenti, q.attuale);
  const spesaMedia = Object.entries(medie).filter(([v]) => v !== C.RISPARMIO).reduce((s, [, c]) => s + c, 0);
  if (spesaMedia) obiettivi += barra("Fondo di emergenza", q.contanti.adesso, C.fondoEmergenza(spesaMedia, 6, 0, 0)[0], COLORE.Risparmi) +
    `<p class="nota">6 mesi di spese, il massimo indicato dalla <a href="${CONSOB}" target="_blank" rel="noopener">guida Consob</a>. La tua media: ${euro(spesaMedia)} al mese.</p>`;
  else obiettivi += `<p class="nota">Il fondo di emergenza si calcola dopo il primo mese intero di spese.</p>`;
  // la torta: solo quello che hai messo via, cioè i risparmi e gli investimenti divisi per tipo
  const scritto = q.investiti.scritto;
  const fette = [["Risparmi", q.contanti.adesso],
    ...(scritto?.parti ? [...TIPI.map((tipo) => [tipo, scritto.parti[tipo] ?? 0]), ["Appena investiti", q.investiti.adesso - scritto.centesimi]]
      : [["Investimenti", q.investiti.adesso]])];
  return numero("Risparmi totali", q.contanti.adesso + q.investiti.adesso, "risparmi e investimenti") +
    carta("Quello che hai messo via", grafico(fette, false)) +
    carta("Obiettivi", obiettivi) +
    riquadro("saldo", "Correggi i risparmi", `<form data-modulo="saldo" class="campi">
      <label>Nei risparmi adesso (€)<input name="risparmi" inputmode="decimal" required></label><button>Salva</button></form>`);
}

// --- Investimenti: quanto hai messo e quanto vale adesso -----------------------
function investimenti(q) {
  const { scritto, messo, adesso } = q.investiti;
  const differenza = adesso - messo;
  const segnati = [...q.acquisti].sort((a, b) => b.data.localeCompare(a.data)).map((a) => `<div class="movimento"><div><b>${euro(a.centesimi)}</b><span class="nota">${dataIt(a.data)}</span></div>
      <button class="leggero" data-azione="elimina" data-raccolta="acquisti" data-id="${h(a.id)}">${ui.conferma === a.id ? "Confermi?" : "Elimina"}</button></div>`).join("");
  return `<section class="carta numero due">
      <div><span>Hai investito</span><strong>${euro(messo)}</strong><span>da ${nomeMese(q.inizio)}</span></div>
      <div><span>Adesso vale</span><strong>${euro(adesso)}</strong><span>${scritto ? `${differenza > 0 ? "+" : ""}${euro(differenza)}` : "non l'hai ancora scritto"}</span></div>
    </section>` +
    carta("Questo mese", barra(`Investito a ${nomeMese(q.attuale)}`, C.messoDaParte(q.movimenti, q.acquisti, q.attuale)[1], q.piano.DaInvestire, COLORE.Investimenti)) +
    riquadro("valore", "Aggiorna quanto vale", `<form data-modulo="valore" class="campi">
      ${TIPI.map((tipo) => `<label>${tipo} (€)<input name="${tipo}" inputmode="decimal" value="${scritto?.parti?.[tipo] ? scritto.parti[tipo] / 100 : ""}"></label>`).join("")}<button>Salva</button></form>` +
      `<p class="nota">${scritto ? `Scritto il ${dataIt(scritto.data)}. Quello che investi dopo si somma da solo.` : "Le cifre le vedi su Revolut: scrivi solo dove hai soldi."}</p>`) +
    riquadro("ordine", "+ Ho investito", `<form data-modulo="acquisto" class="campi">
      <label>Importo (€), con il meno se vendi<input name="importo" inputmode="decimal" required></label>
      <label>Data<input type="date" name="data" value="${dataUtile(q)}" min="${q.inizio}-01" required></label><button>Aggiungi</button></form>` + segnati);
}

// --- Impostazioni (⚙): le cose che si fanno di rado -----------------------------
function impostazioni(q) {
  const rapporto = ui.rapporto ? tabella(["File", "Movimenti", "Conti"], ui.rapporto.map((r) => [h(r.file), r.movimenti, r.conti])) : "";
  const estratti = `<p class="nota">Il PDF si legge qui sul dispositivo. Nei conti del mese entra solo Revolut; di BPER si vede il saldo in Storico.</p>
    <label class="bottone">Scegli i PDF<input type="file" accept="application/pdf" multiple data-azione="importa" hidden></label>${rapporto}`;

  const campi = ["Stipendio", "Affitto", "Casa", "Macchina", ...q.abbonamenti.map((a) => a.nome), "Mediche", "Altro"];
  const annuali = new Set(q.abbonamenti.filter((a) => a.annuale).map((a) => a.nome));
  const avanzo = (q.piano.Stipendio ?? 0) - somma(C.VOCI.map((v) => q.piano[v] ?? 0));
  const piano = `<form data-modulo="piano" class="campi">${campi.map((v) => `<label>${h(v)} (€${annuali.has(v) ? " all'anno" : ""})<input name="${h(v)}" inputmode="decimal" value="${(q.piano[v] ?? 0) / 100}"></label>`).join("")}
      <label>Risparmio (% dello stipendio)<input type="number" min="0" max="100" name="Quota" value="${q.piano.Quota}"></label><label>di cui in contanti (%), il resto si investe<input type="number" min="0" max="100" name="QuotaContanti" value="${q.piano.QuotaContanti}"></label><button>Salva il piano</button></form>
    ${avanzo < 0 ? `<p class="allarme">Il piano supera lo stipendio di ${euro(-avanzo)}</p>` : ""}`;

  const frequenti = C.descrizioniFrequenti(q.movimenti);
  const categorie = `<form data-modulo="regola" class="campi"><label>Se la descrizione contiene<input name="parola" required></label>
      <label>allora la categoria è<select name="categoria">${scelte(Object.keys(C.CATEGORIE))}</select></label><button>Aggiungi la regola</button></form>` +
    (frequenti.length ? `<h2>Senza categoria, le più frequenti</h2>` + frequenti.map(([d, n]) => `<div class="movimento"><div><b>${h(d)}</b><span class="nota">${n} volte</span></div>
      <select data-azione="frequente" data-parola="${h(d)}" aria-label="Categoria">${scelte(Object.keys(C.CATEGORIE), "Da classificare")}</select></div>`).join("") : "") +
    riquadro("tutte-regole", `Tutte le regole (${dati.regole.length})`, tabella(["Parola", "Categoria", ""], dati.regole.map((r) =>
      [h(r.parola), h(r.categoria), `<button class="leggero" data-azione="elimina" data-raccolta="regole" data-id="${h(r.id)}">${ui.conferma === r.id ? "Confermi?" : "Elimina"}</button>`])));

  const abbonamenti = q.abbonamenti.map((a) => `<div class="movimento"><div><b>${h(a.nome)}</b><span class="nota">riconosciuto da: ${h(a.parole.join(", "))}${a.annuale ? " · una volta l'anno" : ""}</span></div>
      <button class="leggero" data-azione="via-abbonamento" data-nome="${h(a.nome)}">${ui.conferma === "a:" + a.nome ? "Confermi?" : "Elimina"}</button></div>`).join("") +
    `<form data-modulo="abbonamento" class="campi"><label>Nome<input name="nome" required></label><label>Parole nell'estratto, separate da virgole<input name="parole"></label>
      <label>Si paga<select name="cadenza">${scelte(["ogni mese", "ogni anno"])}</select></label><button>Aggiungi abbonamento</button></form>`;

  const nomi = `<form data-modulo="altro" class="campi"><label>Il tuo nome come compare negli estratti (uno per riga), per riconoscere i giroconti
    <textarea name="nomi" rows="3">${h((dati.impostazioni.mieiNomi ?? []).join("\n"))}</textarea></label>
    <label>Primo mese da contare<input type="month" name="inizio" value="${dati.impostazioni.inizio ?? ""}"></label><button>Salva</button></form>`;

  const copia = `<p class="nota">La copia è un file con tutti i tuoi dati: tienila in un posto sicuro.</p>
    <p><button data-azione="scarica">Scarica una copia</button></p>
    <label class="bottone leggero">Carica una copia<input type="file" accept="application/json" data-azione="carica" hidden></label>
    <p>${h(utente.email)}</p><button class="leggero" data-azione="esci">${ui.conferma === "esci" ? "Confermi? Toglie i dati da questo dispositivo" : "Esci"}</button>`;

  return riquadro("importa", "Importa estratti (PDF)", estratti) + riquadro("piano", "Stipendio e piano", piano) +
    riquadro("categorie", "Categorie automatiche", categorie) +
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

// un valore scritto a mano (quello dello stesso giorno si sovrascrive)
function scriviValore(posto, quanto, altro = {}) {
  const data = dataUtile(quadro());
  salva("saldi", `${posto}|${data}|manuale`, { conto: posto, data, centesimi: quanto, fonte: "manuale", ...altro });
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
    salva("movimenti", idNuovo(), { data: v.data, centesimi: importo, descrizione: v.descrizione, conto: "Revolut", categoria, origine: "manuale" });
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
    salva("stato", "piano", nuovo);
    ui.avviso = "Piano salvato.";
  },
  saldo(v) {
    const scritti = [["Revolut", v.conto], ["BPER", v.bper], ["Ethniki", v.ethniki], ["Risparmi", v.risparmi]].filter(([, testo]) => testo?.trim())
      .map(([posto, testo]) => [posto, centesimi(testo)]);
    if (!scritti.length || scritti.some(([, c]) => c === null)) throw new Error("Scrivi un importo.");
    for (const [posto, quanto] of scritti) scriviValore(posto, quanto);
    ui.avviso = "Saldi salvati.";
  },
  valore(v) {
    const parti = Object.fromEntries(TIPI.map((tipo) => [tipo, v[tipo].trim() ? centesimi(v[tipo]) : 0]));
    if (Object.values(parti).includes(null) || TIPI.every((tipo) => !v[tipo].trim())) throw new Error("Scrivi almeno un importo.");
    scriviValore("Investimenti", somma(Object.values(parti)), { parti });
    ui.avviso = "Valore salvato.";
  },
  abbonamento(v) {
    const nome = v.nome.trim();
    const parole = v.parole.split(",").map((p) => p.trim()).filter(Boolean);
    const altri = (dati.impostazioni.abbonamenti ?? []).filter((a) => a.nome !== nome);
    salva("stato", "impostazioni", { ...dati.impostazioni, abbonamenti: [...altri, { nome, parole: parole.length ? parole : [nome], conto: "Revolut", annuale: v.cadenza === "ogni anno" }] });
  },
  altro(v) {
    const impostazioni = { ...dati.impostazioni, mieiNomi: v.nomi.split("\n").map((n) => n.trim()).filter(Boolean) };
    if (v.inizio) impostazioni.inizio = v.inizio;
    salva("stato", "impostazioni", impostazioni);
    ui.avviso = "Salvato.";
  },
  acquisto(v) {
    const importo = centesimi(v.importo);
    if (!importo) throw new Error("Scrivi un importo.");
    salva("acquisti", idNuovo(), { data: v.data, centesimi: importo });
    ui.avviso = `Aggiunto: ${euro(importo)} investiti.`;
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
