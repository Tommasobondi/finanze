// Dove stanno i dati. Due versioni con le stesse funzioni:
//  - quella vera usa Cloud Firestore di Google, che tiene una copia sul dispositivo,
//    funziona senza rete e si allinea da sola quando la rete torna
//    (https://firebase.google.com/docs/firestore/manage-data/enable-offline)
//  - quella di prova (indirizzo con ?prova) tiene dati inventati nel browser.
// Ogni documento porta l'ora della modifica ("modificato"): vince la più recente.
// Cancellare vuol dire segnare "eliminato", così anche la cancellazione ha la sua ora.

const RACCOLTE = ["movimenti", "regole", "saldi", "acquisti", "valori", "stato"];
const SDK = "https://www.gstatic.com/firebasejs/13.5.1";

export const idNuovo = () => crypto.randomUUID();

// mette insieme le raccolte nella forma che usa l'app
function componi(raccolte) {
  const vivi = (nome) => [...(raccolte[nome] ?? new Map()).entries()]
    .filter(([, d]) => !d.eliminato).map(([id, d]) => ({ ...d, id }));
  const singolo = (id) => {
    const d = raccolte.stato?.get(id);
    if (!d || d.eliminato) return {};
    const { modificato, ...resto } = d;
    return resto;
  };
  return {
    movimenti: vivi("movimenti").sort((a, b) => a.data.localeCompare(b.data)),
    regole: vivi("regole"), saldi: vivi("saldi"), acquisti: vivi("acquisti"), valori: vivi("valori"),
    piano: singolo("piano"), impostazioni: singolo("impostazioni"),
  };
}

const documento = (op) => op.elimina ? { eliminato: true, modificato: Date.now() } : { ...op.dati, modificato: Date.now() };

// --- versione di prova ----------------------------------------------------------
function archivioProva() {
  const chiave = "finanze-prova";
  const salvato = JSON.parse(localStorage.getItem(chiave) ?? "{}");
  const raccolte = Object.fromEntries(RACCOLTE.map((r) => [r, new Map(salvato[r] ?? [])]));
  let ascoltatore = () => {};
  const avvisa = () => ascoltatore(componi(raccolte), { pendente: false, daCache: false });
  return {
    prova: true,
    ascoltaUtente: (fn) => fn({ email: "prova" }),
    accedi: async () => {},
    esci: async () => { localStorage.removeItem(chiave); location.reload(); },
    ascolta(fn) { ascoltatore = fn; avvisa(); },
    async scrivi(operazioni) {
      for (const op of operazioni) raccolte[op.raccolta].set(op.id, documento(op));
      localStorage.setItem(chiave, JSON.stringify(Object.fromEntries(RACCOLTE.map((r) => [r, [...raccolte[r]]]))));
      await null;                    // avvisa dopo, come fa la versione vera
      avvisa();
    },
  };
}

// --- versione vera ------------------------------------------------------------
async function archivioFirebase(config) {
  const [{ initializeApp }, auth, fs] = await Promise.all(
    ["app", "auth", "firestore"].map((m) => import(`${SDK}/firebase-${m}.js`)));
  const app = initializeApp(config);
  const accesso = auth.getAuth(app);
  const db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  const percorso = (raccolta) => `users/${accesso.currentUser.uid}/${raccolta}`;
  return {
    prova: false,
    ascoltaUtente: (fn) => auth.onAuthStateChanged(accesso, fn),
    accedi: () => auth.signInWithPopup(accesso, new auth.GoogleAuthProvider()),
    async esci() {
      await auth.signOut(accesso);
      await fs.terminate(db);
      await fs.clearIndexedDbPersistence(db);        // toglie la copia dal dispositivo
      location.reload();
    },
    ascolta(fn, errore) {
      const raccolte = {}, meta = {};
      for (const nome of RACCOLTE) {
        fs.onSnapshot(fs.collection(db, percorso(nome)), { includeMetadataChanges: true }, (foto) => {
          raccolte[nome] = new Map(foto.docs.map((d) => [d.id, d.data()]));
          meta[nome] = foto.metadata;
          if (Object.keys(raccolte).length < RACCOLTE.length) return;      // aspetta tutte
          fn(componi(raccolte), {
            pendente: Object.values(meta).some((m) => m.hasPendingWrites),
            daCache: Object.values(meta).some((m) => m.fromCache),
          });
        }, errore);
      }
    },
    // senza rete la promessa si chiude solo quando il server risponde: non va aspettata.
    // Una scrittura per documento: se sul server ce n'è uno più recente, rifiuta solo quello.
    async scrivi(operazioni, errore = console.error) {
      for (const op of operazioni) fs.setDoc(fs.doc(db, percorso(op.raccolta), op.id), documento(op)).catch(errore);
    },
  };
}

export async function apriArchivio(prova, config) {
  return prova ? archivioProva() : archivioFirebase(config);
}
