// Cosa si può fare in Revolut con i soldi messi da parte, e come (raccolto a dicembre 2026).
// Non è un consiglio: cosa comprare e quanto lo decidi tu. Tassi e commissioni non sono
// scritti qui perché cambiano: si controllano ai link.
const COSTI = "https://www.revolut.com/it-IT/legal/standard-fees/";
const DEPOSITO = "https://www.revolut.com/it-IT/legal/pre-contractual-information-instant-access-savings-account/";
const PIANI = "https://help.revolut.com/it-IT/help/wealth/stocks/getting-started-with-etf-s/etfs-investment-plans/";
const link = (indirizzo, nome) => `<a href="${indirizzo}" target="_blank" rel="noopener">${nome}</a>`;

export const PRODOTTI = [
  { nome: "Conto deposito senza vincoli", cosa: "I soldi restano disponibili e prendi interessi.",
    come: "Sposta i soldi dal conto corrente al deposito. Per riprenderli li rimandi al conto.",
    rischio: "Basso. Controlla nel foglio informativo quale garanzia copre i depositi.",
    costi: link(DEPOSITO, "tasso nel foglio informativo") },
  { nome: "Piano di accumulo in ETF", cosa: "Un ETF è un fondo che segue un indice; il piano lo compra a cadenza fissa.",
    come: "Invest → Compra e vendi. Scegli l'ETF, controlla che nella sua pagina ci sia il banner del piano di investimento, imposta importo e frequenza. Per fermarlo: Ordini → Annulla.",
    rischio: "Il valore può scendere molto: puoi riprendere meno di quanto hai messo.",
    costi: `${link(PIANI, "guida Revolut")}, ${link(COSTI, "commissioni")}` },
  { nome: "Azioni e singoli ETF", cosa: "Un'azione è un pezzo di una società.",
    come: "Da Invest cerchi il titolo e fai un ordine di acquisto o di vendita.",
    rischio: "Alto con una sola società: tutto dipende da come va quella.", costi: link(COSTI, "commissioni") },
  { nome: "Obbligazioni", cosa: "Presti soldi a uno Stato o a un'azienda, che paga interessi.",
    come: "Nell'app scorri le obbligazioni, confronti rendimento e rischio e compri. Prima c'è un questionario.",
    rischio: "Chi ha preso il prestito può non pagare; vendendo prima della scadenza il prezzo può essere più basso.",
    costi: `${link("https://revolut.com/it-IT/bonds", "pagina Revolut")}, ${link(COSTI, "commissioni")}` },
  { nome: "Robo-Advisor", cosa: "Revolut gestisce per te un insieme di ETF, con una commissione annua sul saldo.",
    come: "Rispondi a un questionario, ricevi un portafoglio e ci versi i soldi.",
    rischio: "Quello degli ETF, più il costo della gestione.", costi: link("https://revolut.com/it-IT/robo-advisor", "pagina Revolut") },
  { nome: "Criptovalute", cosa: "Monete digitali comprate tramite Revolut Digital Assets.",
    come: "Si comprano e vendono dall'app.",
    rischio: "Molto alto: prezzi instabili e nessuna garanzia sui depositi.", costi: link(COSTI, "commissioni") },
];
