#!/bin/bash
# Installa Blush Notes come programma desktop (icona nel menu, pronta per il dock)
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/.local/share/applications" \
         "$HOME/.local/share/icons/hicolor/scalable/apps" \
         "$HOME/.local/share/icons/hicolor/512x512/apps"
cp "$DIR/icon.svg" "$HOME/.local/share/icons/hicolor/scalable/apps/blush-notes.svg"
cp "$DIR/icon.png" "$HOME/.local/share/icons/hicolor/512x512/apps/blush-notes.png"
cat > "$HOME/.local/share/applications/blush-notes.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Blush Notes
Comment=Blush Note Studio
Exec=python3 $DIR/blush_notes.py
Icon=blush-notes
Terminal=false
Categories=Office;
StartupWMClass=blush-notes
DESK
gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Fatto! Premi Super, scrivi 'Blush Notes' e aggiungila ai preferiti."
