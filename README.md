# Blush Notes

App per appunti solo frontend (React + Vite + Tailwind): niente server, niente account, niente cloud.
Le note restano nel tuo browser; puoi esportarle e ripristinarle quando vuoi.

> **Privacy:** questo repository contiene solo il codice. Le note non sono mai nei file del progetto
> (sono nella memoria del browser) e i file di backup `*.json` sono esclusi da `.gitignore`.

## Funzioni

- Editor ricco: titoli, elenchi puntati/numerati, to-do, citazioni, tabelle, immagini (ridimensionabili,
  allineabili, spostabili), blocchi di codice con note sulle righe, grafici semplici.
- Cartelle e sottocartelle colorate, tag, preferiti, fissate, archivio e cestino.
- Due note affiancate, ricordo del punto in cui eri arrivato in ogni nota.
- Breakpoint con indice, note a comparsa stile Wikipedia con lista laterale.
- Pannello PDF accanto alla nota: evidenzia, sottolinea, commenta, disegna, gomma, annulla/ripeti,
  PDF annotato da scaricare.
- Esportazione della nota in PDF (con immagini e tabelle) e backup completo in JSON.
- Suggerimenti di parole (maiuscole e accenti), chiusura automatica di parentesi e virgolette,
  Alt+↑/↓ per spostare le righe.

## Sviluppo

```bash
npm ci
npm run dev       # http://localhost:5173
npm run build     # crea la cartella dist/
npx tsc --noEmit  # controllo dei tipi
```

## Pubblicare gratis su GitHub Pages

Fai push su `main` e, in *Settings → Pages*, scegli **GitHub Actions**: il workflow in
`.github/workflows/deploy.yml` compila e pubblica da solo.

## Versione desktop per Linux

Vedi [`linux-desktop/README.md`](linux-desktop/README.md).

## Licenza

Non ancora specificata: aggiungi un file `LICENSE` prima di rendere il repository pubblico.
L'app include font (DM Sans, Fraunces, DM Mono, DejaVu Sans) e librerie (pdf.js, pdf-lib, React, ecc.)
ciascuno con la propria licenza.

---

## English

Blush Notes is a frontend-only notes app (React + Vite + Tailwind). There is no server and no account:
notes live in your browser and can be exported/restored as JSON. This repository contains code only —
never your notes. Build with `npm ci && npm run build`; Linux desktop wrapper in `linux-desktop/`.
No license has been chosen yet — add a `LICENSE` file before publishing.
