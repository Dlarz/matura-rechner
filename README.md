# Matura-Rechner (Kanti Luzern)

Statische Web-App, mit der Kanti-Schüler/innen prüfen können, ob sie mit ihren Noten die Matura bestehen.
Sie läuft komplett im Browser: kein Server, kein Login, keine Abhängigkeiten, kein Build-Schritt.

> Grobe Abschätzung, keine sichere Prognose. Massgebend ist das Reglement der Schule.

## Funktionen

- **Noten**: 5 Prüfungsfächer (Erfahrungsnote + schriftlich + mündlich) und 9 Fächer ohne Prüfung. Rohschnitte wie 4.37 werden auf halbe Noten gerundet (x.25/x.75 aufrunden). Pro Fach siehst du Prüfungsschnitt, Fachschnitt, Maturanote und Punkte, bei .25/.75 auch die Rundungsrichtung mit Begründung.
- **Resultat**: «Bestehensnormen erfüllt» oder «Matura gefährdet!» mit Grund, Reserve bzw. fehlenden Pluspunkten und erlaubten Noten unter 4.
- **Was brauche ich?**: Mindestnoten für die noch leeren Prüfungen, pro Fach und gesamt.
- **Worst Case**: Wie tief die Prüfungen schlimmstenfalls ausfallen dürfen: überall gleiche Note, pro Fach (mit Rangliste) und die absolut schlechteste Kombination, die noch reicht.
- Automatisches Speichern im Browser (localStorage), «Link teilen» (Noten im URL-Hash, ohne Name), Dark Mode nach System.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `src/rules.js` | **Alle Regeln an einer Stelle**: Kompensationsfaktor, max. Noten unter 4, Notenskala, Fächerliste |
| `src/calc.js` | Rechenlogik ohne DOM (Rundung, Auswertung, «Was brauche ich?», Worst Case) |
| `src/share.js` | Teilen-Link (Kodierung/Dekodierung), Umwandlung der Eingaben |
| `src/app.js` | Oberfläche |
| `index.html`, `assets/styles.css` | Seite und Design |
| `test/` | Unit-Tests (eigener Mini-Runner, läuft in Node **und** im Browser) |

### Rechnen ohne Gleitkommafehler

Intern wird nur mit Ganzzahlen gerechnet: Noten in Halben (4.5 → 9), Prüfungssummen in Halben,
Fachschnitte in Achteln. So kann die .25/.75-Rundung nie durch Gleitkommafehler kippen.
Auch Rohschnitte wie `4.2499999` werden als exakte Dezimalzahl gelesen.

### Regeln anpassen (z.B. MAR 2023)

Nur `src/rules.js` ändern: `compensationFactor`, `maxBelowPassMark`, `passMark` und die Liste
`subjects` (`exam: true` = mit Maturaprüfung). Fächernamen sind optional (`name: null` zeigt nur das Kürzel,
z.B. bei der Maturaarbeit). Achtung: Wenn sich die Fächerliste ändert, ändert sich auch das Format der Teilen-Links.

`examChoice` legt fest, dass die 5. Maturaprüfung entweder in Englisch oder im Ergänzungsfach ist. In der App
wählt man das in der Prüfungsfach-Karte, das andere Fach erscheint dann bei den Fächern ohne Prüfung.
Die Wahl ändert nur die Beschriftung, nicht die Rechnung.

### Algorithmen

- **Was brauche ich?**: Für jedes offene Fach werden alle Prüfungssummen von unten durchprobiert (die Maturanote
  steigt monoton mit der Summe). Andere offene Prüfungen werden dabei mit der Erfahrungsnote angenommen.
  Gesamt: alle offenen Prüfungen gleich, alle halben Noten von 1 bis 6 durchprobieren.
- **Absoluter Worst Case**: Nur schriftlich + mündlich zählt. Pro Fach wird für jede erreichbare Maturanote
  die kleinste Summe bestimmt, danach werden alle Kombinationen durchsucht (höchstens etwa 6⁵ statt 11¹⁰).
  Die Tests vergleichen das mit einer langsamen Brute-Force-Referenz über alle 21⁵ Summen und über einzelne Noten.

## Tests

Im Browser: lokalen Server starten (siehe unten) und `http://localhost:8080/test/` öffnen.

Mit Node.js (ab Version 18):

```powershell
npm test
```

Die GitHub Action führt die Tests bei jedem Push automatisch aus und veröffentlicht nur, wenn sie grün sind.

## Lokal starten

```powershell
python -m http.server 8080
```

Dann `http://localhost:8080` öffnen. (Wegen der ES-Module funktioniert ein Doppelklick auf `index.html` nicht.)

## Auf GitHub Pages veröffentlichen

1. Auf GitHub ein neues Repository anlegen, z.B. `matura-rechner` (öffentlich oder privat mit Pages-Berechtigung).
2. Im Projektordner:

   ```powershell
   git init -b main
   ```

   ```powershell
   git add .
   ```

   ```powershell
   git commit -m "Matura-Rechner"
   ```

   ```powershell
   git remote add origin https://github.com/DEIN-NAME/matura-rechner.git
   ```

   ```powershell
   git push -u origin main
   ```

3. Auf GitHub: **Settings → Pages → Build and deployment → Source: «GitHub Actions»** wählen.
4. Unter **Actions** läuft «Tests und Deploy auf GitHub Pages». Danach ist die App unter
   `https://DEIN-NAME.github.io/matura-rechner/` erreichbar.

Jeder weitere Push auf `main` testet und veröffentlicht automatisch neu.

Alternative ohne Action: Settings → Pages → Source «Deploy from a branch», Branch `main`, Ordner `/ (root)`.
Das funktioniert auch, weil alle Pfade relativ sind. Dann laufen die Tests aber nicht automatisch.
