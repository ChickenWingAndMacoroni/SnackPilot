# ⚡ SnackPilot – gesicherte Version 2

> **Rückweg:** Dieser Zweig enthält die alte Version 2, so wie sie vor dem Update auf Version 3 lief. Falls ein Update Probleme macht: auf GitHub **Settings → Pages → Branch** auf `version-2` stellen und speichern. Nach etwa einer Minute die App auf dem iPad einmal öffnen, komplett schließen und neu öffnen. Die Daten auf dem iPad bleiben dabei erhalten. Zurück zur neuen Version: Branch wieder auf `ccr-c3c48a93-uehtq5` stellen.

Kassen-App für den Schulkiosk im Dark-Neon-Look. Sie läuft offline auf dem iPad, und alle Daten bleiben auf dem Gerät.

- **Verkauf:** Produkte antippen, Menge per Ziffernblock, Rückgeld wird berechnet.
- **Schichten:** Beim Start und am Ende wird das Geld gezählt, am Ende auch das Lager. Die App vergleicht das mit den Verkäufen und zeigt fehlendes Geld oder fehlende Ware.
- **Admin (Lehrer, PIN):** Produkte, Preise und Fotos verwalten, Lager auffüllen und korrigieren, Schicht-Berichte ansehen, Verkäufe stornieren, Backup erstellen.

Start-PIN: `1234` (bitte sofort ändern).

## Auf dem iPad installieren
1. Die Seite in **Safari** öffnen.
2. Teilen-Symbol → **„Zum Home-Bildschirm“**.
3. Die App ab jetzt nur noch über das Symbol auf dem Home-Bildschirm öffnen.

## Produkte hinzufügen
Im Admin-Bereich unter **Produkte & Preise**:
- **📦 Aus Katalog:** Mitgelieferte Produkte mit Foto, ein Tipp zum Hinzufügen.
- **＋ Neues Produkt:** Name und Preis eintragen. Das Foto kommt von der iPad-Kamera oder über **🔎 Foto im Internet** (Suche in Open Food Facts, braucht Internet). Das Foto wird danach auf dem Gerät gespeichert.

## Bildnachweis
Die Produktfotos in `images/` stammen von [Open Food Facts](https://world.openfoodfacts.org) und stehen unter der Lizenz [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de). Sie wurden verkleinert. Ausnahme: Die Wasser-Fotos `aqua-mia-*.jpg` wurden vom Projekt selbst bereitgestellt.

Schrift: [Outfit](https://fonts.google.com/specimen/Outfit) (SIL Open Font License, siehe `fonts/OFL.txt`).
