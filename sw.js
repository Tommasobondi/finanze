// Il "service worker" tiene una copia del programma sul dispositivo, così l'app
// si apre anche senza rete (https://developer.mozilla.org/docs/Web/API/Service_Worker_API).
const COPIA = "finanze-2";
const SDK = "https://www.gstatic.com/firebasejs/13.5.1";
const PDF = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/6.5.438";
const PROGRAMMA = ["./", "index.html", "stile.css", "manifest.webmanifest", "icone/icona.svg", "icone/icona-192.png",
  "js/app.js", "js/calcoli.js", "js/importa.js", "js/archivio.js", "js/grafici.js", "js/revolut.js", "js/config.js",
  // le librerie si salvano subito, così l'app si apre senza rete già dopo la prima volta
  `${SDK}/firebase-app.js`, `${SDK}/firebase-auth.js`, `${SDK}/firebase-firestore.js`,
  `${PDF}/pdf.min.mjs`, `${PDF}/pdf.worker.min.mjs`];
const LIBRERIE = ["https://www.gstatic.com/firebasejs/", "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(COPIA).then((c) => c.addAll(PROGRAMMA)));
});

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  // toglie solo le copie vecchie di questa app: l'indirizzo github.io è condiviso con altre pagine
  for (const nome of await caches.keys()) if (nome.startsWith("finanze-") && nome !== COPIA) await caches.delete(nome);
  await clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const indirizzo = e.request.url;
  const nostro = indirizzo.startsWith(self.registration.scope);
  const libreria = LIBRERIE.some((l) => indirizzo.startsWith(l));
  if (e.request.method !== "GET" || (!nostro && !libreria)) return;   // i dati li gestisce Firestore
  e.respondWith((async () => {
    const copia = await caches.open(COPIA);
    // le librerie hanno la versione nell'indirizzo: la copia va sempre bene.
    // Il programma invece si prova prima in rete, per avere gli aggiornamenti.
    if (libreria) {
      const pronta = await copia.match(e.request);
      if (pronta) return pronta;
    }
    try {
      // "no-cache": il programma si ricontrolla ogni volta, così gli aggiornamenti arrivano subito
      const risposta = await fetch(e.request, nostro ? { cache: "no-cache" } : {});
      if (risposta.ok) copia.put(e.request, risposta.clone());
      return risposta;
    } catch (errore) {
      const pronta = await copia.match(e.request, { ignoreSearch: true });
      if (pronta) return pronta;
      throw errore;
    }
  })());
});
