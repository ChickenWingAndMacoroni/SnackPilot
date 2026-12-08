# ⚡ SnackPilot

Kassen-App für den Schulkiosk im Dark-Neon-Look. Sie läuft offline auf dem iPad, und alle Daten bleiben auf dem Gerät.

- **Verkauf:** Produkte antippen, Menge per Ziffernblock, Rückgeld wird berechnet.
- **Schichten:** Beim Start und am Ende wird das Geld gezählt, am Ende auch das Lager. Die App vergleicht das mit den Verkäufen und zeigt fehlendes Geld oder fehlende Ware.
- **Admin (Lehrer, PIN):** Produkte, Preise und Fotos verwalten, Lager auffüllen und korrigieren, Schicht-Berichte ansehen, Verkäufe stornieren, Backup erstellen.

Start-PIN: `1234` (bitte sofort ändern).

## Weitere Funktionen
- **Spontan-Kontrolle:** Mitten in der Schicht die Kasse zählen. Die App zeigt sofort, ob Geld fehlt.
- **Abgebrochene Verkäufe:** Geleerte Warenkörbe, nachträglich verringerte Mengen und Warenkörbe, die durch Neuladen verloren gingen, stehen im Schicht-Bericht.
- **Statistik:** Umsatz pro Tag, pro Wochentag und pro Pause, Bestseller, Gewinn und Klau-Trend (Verlust pro Woche). Jedes Diagramm hat auch eine Tabellen-Ansicht.
- **Gewinn:** Einkaufspreis pro Stück eintragen. Der Packungs-Rechner hilft dabei, z. B. 2,99 € für 10 Stück → 0,30 €.
- **Einkaufsliste:** Berechnet aus den Verkäufen der letzten 4 Wochen, was gekauft werden muss: genug für 5 Verkaufstage plus 20 % Reserve, in ganzen Packungen. Die Liste lässt sich per WhatsApp oder Mail teilen. Ladenhüter werden markiert.
- **Übungsmodus:** Ein Probe-Verkauf mit Schritt-für-Schritt-Anleitung für alle, die so eine App noch nie benutzt haben. Dabei wird nichts gespeichert.
- **Hilfe & Datenschutz:** Eine einfache Anleitung und eine Übersicht, welche Daten wo gespeichert werden.
- **Admin-Schutz:** Der Admin-Bereich sperrt sich nach 2 Minuten ohne Tippen. Nach 5 falschen PINs ist er 5 Minuten gesperrt, und die falschen Versuche werden beim nächsten Login angezeigt.
- **Backups:** Jede Woche erinnert die App an ein Backup. Zusätzlich legt das iPad täglich und vor jedem Löschen automatisch eine Sicherheitskopie an (die letzten 7 Tage).

Die Checkliste **„Erste Schritte“** in der Admin-Übersicht führt durch die Einrichtung: PIN, Pausenzeiten, Lager, Einkaufspreise, Übungsmodus und erstes Backup.

## Auf dem iPad installieren
1. Die Seite in **Safari** öffnen.
2. Teilen-Symbol → **„Zum Home-Bildschirm“**.
3. Die App ab jetzt nur noch über das Symbol auf dem Home-Bildschirm öffnen.

## Falls ein Update Probleme macht
Der Zweig `version-2` enthält die Version vor dem Update. Zum Zurückschalten auf GitHub **Settings → Pages → Branch** auf `version-2` stellen und speichern. Nach etwa einer Minute die App auf dem iPad einmal öffnen, komplett schließen und neu öffnen. Die Daten auf dem iPad bleiben erhalten. Zurück zur neuen Version: Branch wieder auf `ccr-c3c48a93-uehtq5` stellen.

## Produkte hinzufügen
Im Admin-Bereich unter **Produkte & Preise**:
- **📦 Aus Katalog:** Mitgelieferte Produkte mit Foto, ein Tipp zum Hinzufügen.
- **＋ Neues Produkt:** Name und Preis eintragen. Das Foto kommt von der iPad-Kamera oder über **🔎 Foto im Internet** (Suche in Open Food Facts, braucht Internet). Das Foto wird danach auf dem Gerät gespeichert.

## Tests
Die Rechen-Logik (`logic.js`) hat automatische Tests: Statistik, Gewinn, Klau-Trend, Einkaufsliste, Kassen-Kontrolle und PIN-Sperre. Ausführen mit Node.js (getestet mit Version 22):

```
node --test
```

## Bildnachweis
Die Produktfotos in `images/` stammen von [Open Food Facts](https://world.openfoodfacts.org) und stehen unter der Lizenz [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de). Sie wurden verkleinert. Ausnahme: Die Wasser-Fotos `aqua-mia-*.jpg` wurden vom Projekt selbst bereitgestellt.

Schrift: [Outfit](https://fonts.google.com/specimen/Outfit) (SIL Open Font License, siehe `fonts/OFL.txt`).
