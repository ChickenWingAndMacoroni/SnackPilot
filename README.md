# ⚡ SnackPilot

Kassen-App für den Schulkiosk im Clean-Glass-Look. Sie läuft offline auf dem iPad, und alle Daten bleiben auf dem Gerät.

- **Verkauf:** Produkte antippen, Menge per Ziffernblock, Rückgeld wird berechnet.
- **Schichten:** Beim Start und am Ende wird das Geld gezählt, am Ende auch das Lager. Die App vergleicht das mit den Verkäufen und zeigt fehlendes Geld oder fehlende Ware.
- **Admin (Herr Putz, PIN):** Produkte, Preise und Fotos verwalten, Lager auffüllen und korrigieren, Schicht-Berichte ansehen, Verkäufe stornieren, Backup erstellen.

Start-PIN: `1234` (bitte sofort ändern).

## Anmeldung mit PIN (Team)
Herr Putz schaltet sie unter **Admin → Team** ein: eigene Admin-PIN festlegen, Verkäufer anlegen (Spitzname reicht), einschalten. Vorher bleibt alles wie gewohnt.

- **Schichtstart:** Jeder tippt auf den eigenen Namen und gibt die eigene PIN ein. Dann werden Geld und Ware gezählt, ohne dass die App ihre Zahlen verrät.
- **Wechsel:** Oben auf den Namen tippen → übergeben oder sperren. Ein offener Warenkorb wechselt nur nach Rückfrage. Nach dem Neuladen meldet man sich neu an. Beim Verkaufen selbst braucht man keine PIN.
- **Schichtende:** Geld und Ware zählen. Soll = Anfang + Ware rein + Korrekturen − Abschreibungen − verkauft. Geld und Ware werden getrennt verglichen. Beispiel: Anfang 50, verkauft 20, gezählt 25 → 5 fehlen, auch wenn die Kasse stimmt. Korrigiert Herr Putz den Bestand während der Schicht von Hand, steht die Schicht danach unter „Noch zu klären“, auch wenn am Ende alles passt.
- **Abweichungen gehören zur Schicht, nie zu einer Person.** Die Anmeldung zeigt nur, wer angemeldet war.
- **Prüfen:** Offene Abweichungen stehen oben in der Admin-Übersicht. Herr Putz kann sie später mit seiner PIN prüfen, nachzählen und eine Notiz schreiben. Die ursprünglichen Zahlen und der heutige Bestand ändern sich dadurch nicht.
- **Storno nach einer Zählung:** Wurde die Ware seit dem Verkauf bereits gezählt, bleibt der gezählte Bestand beim Storno erhalten. Bei Verkäufen der laufenden Schicht erscheinen diese Artikel unter „Noch zu klären“. Herr Putz prüft Rückgabe und Auszahlung. Das Storno allein zählt nicht als Fehlbestand.
- **Kaputt, abgelaufen, genehmigt verschenkt:** Admin → Lager → **Abschreiben** mit Grund.

**Grenzen:** Alles liegt nur auf dem Gerät. PINs werden nur als Prüfwert gespeichert (PBKDF2-SHA-256 mit eigenem Salz). Eine kurze PIN schützt trotzdem nicht vor jemandem, der das entsperrte iPad lange in der Hand hat. iPad mit Code sperren und wegschließen. Backups enthalten Namen und Berichte, aber keine PINs; auf einem neuen Gerät bekommt jeder eine neue PIN.

## Weitere Funktionen
- **Spontan-Kontrolle:** Mitten in der Schicht die Kasse zählen. Die App zeigt sofort, ob Geld fehlt.
- **Abgebrochene Verkäufe:** Geleerte Warenkörbe, nachträglich verringerte Mengen und Warenkörbe, die durch Neuladen verloren gingen, stehen im Schicht-Bericht.
- **Statistik:** Umsatz pro Tag, pro Wochentag und pro Pause, Bestseller, Gewinn, Abweichungen pro Woche und Produkte, bei denen es öfter nicht passt. Jedes Diagramm hat auch eine Tabellen-Ansicht.
- **Gewinn:** Einkaufspreis pro Stück eintragen. Der Packungs-Rechner hilft dabei, z. B. 2,99 € für 10 Stück → 0,30 €.
- **Einkaufsliste:** Berechnet aus den Verkäufen der letzten 4 Wochen, was gekauft werden muss: genug für 5 Verkaufstage plus 20 % Reserve, in ganzen Packungen. Die Liste lässt sich per WhatsApp oder Mail teilen. Ladenhüter werden markiert.
- **Deine erste Schicht:** Anleitung zum Mitmachen für Schüler, auf dem Startbildschirm und in der Hilfe. Kurze Kapitel vom Anmelden bis zum Schichtende: Geld und Ware zählen, verkaufen, kassieren, Rückgeld, Fehler und Übergabe. Die Kapitel passen sich an die Einstellungen an (mit oder ohne PIN, mit oder ohne Zählen). Jedes Kapitel lässt sich einzeln öffnen und wiederholen. Alles darin ist erfunden, und es wird nichts gespeichert, auch nicht mitten in einer echten Schicht.
- **Übungsmodus:** Ein Probe-Verkauf mit Schritt-für-Schritt-Anleitung für alle, die so eine App noch nie benutzt haben. Dabei wird nichts gespeichert.
- **Hilfe & Datenschutz:** Eine einfache Anleitung und eine Übersicht, welche Daten wo gespeichert werden.
- **Admin-Schutz:** Der Admin-Bereich sperrt sich nach 2 Minuten ohne Tippen. Nach 5 falschen PINs ist er 5 Minuten gesperrt, und die falschen Versuche werden beim nächsten Login angezeigt.
- **Backups:** Jede Woche erinnert die App an ein Backup. Zusätzlich legt das iPad täglich und vor jedem Löschen automatisch eine Sicherheitskopie an (die letzten 7 Tage).

Die Checkliste **„Erste Schritte“** in der Admin-Übersicht führt durch die Einrichtung: PIN, Team, Pausenzeiten, Lager, Einkaufspreise, Übungsmodus und erstes Backup.

## Design und Effekte
Dunkles Glas-Design mit leuchtendem Hintergrund. Beim Antippen leuchtet der Knopf an der berührten Stelle auf, Produkte fliegen in den Warenkorb, die Summe rollt neu ein, und nach jedem Verkauf erscheint ein Haken. Die Markierung unter den Admin-Tabs gleitet mit, und die Diagramme wachsen beim Öffnen.

Unter **Admin → Einstellungen → ✨ Effekte** gibt es vier Stufen:
- **Automatisch** (Standard): Die App misst beim ersten Start, wie schnell das Gerät ist, und merkt sich das. Ruckelt es später während der Effekte zweimal hintereinander, schaltet sie von selbst auf „Sparsam“. „Automatisch“ erneut antippen misst neu.
- **Voll:** alle Effekte, auch Unschärfe hinter Fenstern und bewegter Hintergrund.
- **Sparsam:** nur leichte Effekte, ohne Unschärfe und Flug-Animation.
- **Aus:** keine Bewegung. Ist am Gerät „Bewegung reduzieren“ eingeschaltet, wählt „Automatisch“ das von selbst.

Die Effekte laufen abgeschirmt: Selbst wenn ein Effekt einen Fehler hat, verkauft die Kasse ganz normal weiter.

## Auf dem iPad installieren
1. Die Seite in **Safari** öffnen.
2. Teilen-Symbol → **„Zum Home-Bildschirm“**.
3. Die App ab jetzt nur noch über das Symbol auf dem Home-Bildschirm öffnen.

## Falls ein Update Probleme macht
Ruckelt die App, zuerst **Admin → Einstellungen → ✨ Effekte** auf „Sparsam“ oder „Aus“ stellen.

**Vor dem Zurückwechseln:** Schicht beenden und auf jedem Gerät ein Backup speichern. Die Sicherung des Programms enthält keine Verkäufe. Ältere Versionen kennen die Team-Anmeldung und die geschützte Admin-PIN nicht. Dort kann wieder die Start-PIN gelten. Die Kasse dann nicht unbeaufsichtigt lassen.

Die direkte Vorgängerversion von 3.1 ist [`7e279e1`](https://github.com/ChickenWingAndMacoroni/SnackPilot/tree/7e279e1d9d2c3eb295470843d29ad3aa2737b78f). Der Zweig `version-2` ist **älter**. Für eine Rückkehr den Stand von `7e279e1` als neuen Commit mit einem noch nie verwendeten Cache-Namen in `sw.js` bereitstellen. Nach dem Update die App einmal online öffnen, kurz warten, komplett schließen und neu öffnen.

## Produkte hinzufügen
Im Admin-Bereich unter **Produkte & Preise**:
- **📦 Aus Katalog:** Mitgelieferte Produkte mit Foto, ein Tipp zum Hinzufügen.
- **＋ Neues Produkt:** Name und Preis eintragen. Das Foto kommt von der iPad-Kamera oder über **🔎 Foto im Internet** (Suche in Open Food Facts, braucht Internet). Das Foto wird danach auf dem Gerät gespeichert.

## Tests
Ohne Zusatzpakete, mit Node.js (getestet mit Version 22). Geprüft werden die Rechen-Logik (`logic.js`), die PIN-Prüfung (`auth.js`) und die echte App über ihre Knöpfe: Verkauf, Anmeldung, Schichten, Zählen, Prüfung, Backup und voller Speicher.

```
node --test
TZ=Europe/Berlin node --test
```

Im echten Chrome (einmalig `npm i playwright-core`):

```
node handover/e2e/accountability.js <Ordner für Screenshots> [Ordner mit alter Version]
node handover/e2e/cart.js
node handover/e2e/tutorial.js
node handover/e2e/bench.js <Ordner mit alter Version>
```

## Bildnachweis
Die Produktfotos in `images/` stammen von [Open Food Facts](https://world.openfoodfacts.org) und stehen unter der Lizenz [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de). Sie wurden verkleinert. Ausnahme: Die Wasser-Fotos `aqua-mia-*.jpg` wurden vom Projekt selbst bereitgestellt.

Schrift: [Outfit](https://fonts.google.com/specimen/Outfit) (SIL Open Font License, siehe `fonts/OFL.txt`).
