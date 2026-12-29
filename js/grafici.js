// I due grafici, disegnati a mano in SVG: non servono librerie e funzionano senza rete.

export const COLORE = {
  "Affitto": "#257de0", "Casa": "#f47230", "Macchina": "#00b894", "Abbonamenti": "#f2a600",
  "Mediche": "#ee7fac", "Altro": "#008a17", "Risparmio e investimenti": "#6a4ce2",
  "Da classificare": "#9c9c9c", "Spese extra": "#8d6e63", "Libero": "#d9d9d9",
  // il conto è grigio, i risparmi verdi, gli investimenti tutti in toni di viola
  "Conto Revolut": "#257de0", "Risparmi": "#00b894", "Investimenti": "#6a4ce2", "Appena investiti": "#d5cbf8",
  "ETF": "#6a4ce2", "Azioni": "#9d86ee", "Obbligazioni": "#3f2a9e", "Robo-Advisor": "#c3b3f5", "Cripto": "#b0489c",
  "BPER": "#cbcbcb", "Ethniki": "#cbcbcb",
};

// i conti che si vedono solo in «Tutti i tuoi soldi», in grigio chiaro col lucchetto
export const BLOCCATI = ["BPER", "Ethniki"];
const lucchetto = (x, y) => `<g transform="translate(${x} ${y})" pointer-events="none">
  <path d="M -4 0 v -4 a 4 4 0 0 1 8 0 v 4" fill="none" stroke="#444" stroke-width="2.4"/>
  <rect x="-7" y="-1" width="14" height="11" rx="2" fill="#444"/></g>`;

// torta a ciambella: fette = [[nome, centesimi]]; ogni fetta si può toccare
export function torta(fette, formato) {
  const piene = fette.filter(([, c]) => c > 0);
  const totale = piene.reduce((s, [, c]) => s + c, 0);
  const R = 100, r = 62;
  // niente ancora da disegnare: un anello grigio, che si colora appena ci sono cifre
  if (!totale) return `<svg class="torta" viewBox="-102 -102 204 204" role="img" aria-label="Grafico ancora vuoto">
    <circle r="${(R + r) / 2}" fill="none" stroke="var(--bordo)" stroke-width="${R - r}"/></svg>`;
  let angolo = -Math.PI / 2;
  const lucchetti = [];                          // si disegnano per ultimi, sopra tutte le fette
  const punto = (raggio, a) => `${(raggio * Math.cos(a)).toFixed(2)} ${(raggio * Math.sin(a)).toFixed(2)}`;
  const spicchi = piene.map(([nome, c]) => {
    // una fetta sola: l'arco si ferma un filo prima, altrimenti sparisce
    const ampiezza = Math.min((c / totale) * Math.PI * 2, Math.PI * 2 - 0.001);
    const [da, a] = [angolo, angolo + ampiezza];
    angolo = a;
    const lungo = ampiezza > Math.PI ? 1 : 0;
    if (BLOCCATI.includes(nome)) lucchetti.push(lucchetto(...punto((R + r) / 2, (da + a) / 2).split(" ")));
    return `<path d="M ${punto(R, da)} A ${R} ${R} 0 ${lungo} 1 ${punto(R, a)} L ${punto(r, a)}
      A ${r} ${r} 0 ${lungo} 0 ${punto(r, da)} Z" fill="${COLORE[nome]}" stroke="var(--carta)" stroke-width="2"
      data-azione="fetta" data-nome="${nome}"><title>${nome}: ${formato(c)}</title></path>`;
  });
  return `<svg class="torta" viewBox="-102 -102 204 204" role="img">${spicchi.join("")}${lucchetti.join("")}</svg>`;
}

// colonne impilate: mesi = etichette, serie = {voce: [centesimi per mese]}
export function colonne(mesi, serie, formato) {
  const voci = Object.keys(serie).filter((v) => serie[v].some((c) => c > 0));
  const totali = mesi.map((_, i) => voci.reduce((s, v) => s + serie[v][i], 0));
  const massimo = Math.max(...totali, 1);
  const L = 360, H = 260, base = H - 22, passo = L / mesi.length, largo = Math.min(passo * 0.62, 48);
  const disegno = mesi.map((mese, i) => {
    let y = base;
    const x = passo * i + (passo - largo) / 2;
    const pezzi = voci.filter((v) => serie[v][i] > 0).map((v) => {
      const alto = (serie[v][i] / massimo) * (base - 22);
      y -= alto;
      return `<rect x="${x}" y="${y}" width="${largo}" height="${alto}" fill="${COLORE[v]}" stroke="var(--carta)" stroke-width="2"><title>${mese}, ${v}: ${formato(serie[v][i])}</title></rect>`;
    });
    return `${pezzi.join("")}<text x="${x + largo / 2}" y="${H - 6}" text-anchor="middle">${mese}</text>
      <text x="${x + largo / 2}" y="${y - 6}" text-anchor="middle" class="piccolo">${formato(totali[i])}</text>`;
  });
  const legenda = voci.map((v) => `<span><i style="background:${COLORE[v]}"></i>${v}</span>`).join("");
  return `<svg class="colonne" viewBox="0 0 ${L} ${H}" role="img">${disegno.join("")}</svg><div class="legenda riga">${legenda}</div>`;
}
