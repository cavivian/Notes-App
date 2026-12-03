# Versione desktop per Linux

Piccolo programma Python che avvia un server locale sulla porta 4173 e apre l'app in una finestra
tutta sua (modalità app di Brave/Chromium). Non serve altro che Python 3 e Brave o Chromium.

Dalla cartella principale del progetto:

```bash
npm ci
npm run build
cp -r dist linux-desktop/dist
cd linux-desktop
./install.sh          # crea l'icona nel menu delle applicazioni
python3 blush_notes.py   # oppure avvio diretto
```

I dati (note, PDF) restano nel profilo del browser dell'app, in `~/.config/blush-notes-app`:
non sono mai dentro questa cartella.
