# Student

[![CI](https://github.com/Freud170/student-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/Freud170/student-v2/actions/workflows/ci.yml)

Appserver zur Verwaltung von Studierenden, Adressen (1:1) und Prüfungsleistungen
(1:N) für das Modul Software Engineering an der Hochschule Karlsruhe.
`Student` ist das zentrale Aggregate; REST und GraphQL nutzen dieselben Services.

| Bereich | Technik |
|---|---|
| Anwendung | TypeScript, Node, pnpm, Hono, Zod, GraphQL Yoga |
| Persistenz | PostgreSQL, Drizzle, Transaktionen und optimistische Versionsprüfung |
| Security | Keycloak/OIDC mit jose, Rollen `admin`/`student`, HTTPS mit TLS 1.3, CORS |
| Tests und Qualität | Vitest, Bruno, k6, Oxlint, Oxfmt, GitHub Actions, SonarQube, OWASP Dependency Check |
| Betrieb und Dokumentation | TOML, Pino, Docker Compose, Prometheus/Grafana, AsciiDoctor/PlantUML |

## Einrichtung und lokaler Start

Voraussetzungen: Node `^26.13.0`, pnpm `^12.19.0`, Docker sowie eingerichtete
PostgreSQL- und Keycloak-Bestände. Alle Befehle gelten ab dem Projektverzeichnis,
sofern kein Verzeichniswechsel angegeben ist.

1. [PostgreSQL einrichten bzw. vorhandene Volumes prüfen](extras/compose/postgres/ReadMe.md).
2. [Vorhandenen Keycloak anbinden](extras/compose/keycloak/ReadMe.md), einschließlich
   lokaler `.env`, TLS-Dateien und Images.
3. Vor dem Start Container, Ports und Volume-Zuordnung prüfen. Die erste Abgabe
   darf die gemeinsam verwendeten Bestandsvolumes nicht gleichzeitig nutzen.

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
docker compose -f extras/compose/backend/compose.yml up -d --wait
pnpm run dev
```

Die App ist unter <https://localhost:3000> erreichbar. `pnpm run start` startet ohne
Watch-Modus; `Strg+C` beendet Server und DB-Pool. Port 3000 muss frei sein.
Der Start lädt keine Testdaten. Die Entwicklungszertifikate sind selbstsigniert;
Clients müssen den jeweiligen Zertifikaten vertrauen.

Die Anwendung verwendet PostgreSQL **19rc1** mit `pg_data_student_v2`,
`pg_tablespace_student_v2` und `pg_init_student_v2`. Keycloak **26.7.4** verwendet
weiterhin seine **19beta4**-Datenbank und die alten Volumes. Diese Datenbestände
sind nicht zwischen den PostgreSQL-Versionen austauschbar. Bestehende Volumes,
Realms, Benutzer und Zertifikate erhalten; keine erneute Initialisierung vornehmen.

Nach dem Beenden der lokalen App:

```powershell
docker compose -f extras/compose/backend/compose.yml down
```

## Konfiguration

Die lokale Konfiguration steht in [src/config/config.toml](src/config/config.toml),
die Container-Konfiguration in
[extras/compose/student/config.toml](extras/compose/student/config.toml).
c12 liest TOML, Zod prüft die Werte. Relative Dateipfade gelten ab dem
Projektverzeichnis. Zugangsdaten kommen aus lokalen Dateien.

| Abschnitt | Inhalt |
|---|---|
| `[server]` | Port, HTTPS-Zertifikat und Schlüssel, HTTP/1.1 zusätzlich zu HTTP/2 |
| `[db]` | Host, Datenbank, Passwort-/CA-Datei, Pool und Timeouts, `populate` |
| `[keycloak]` | Issuer, JWKS-Adresse, Client-ID, Audience und CA-Datei |
| `[log]` | Level, Ausgabe `console`/`file`/`both`, Dateipfad, lesbare Konsole |
| `[cors]` | Erlaubte Browser-Origins |

### Keycloak-Konfiguration

Keycloak-Tokens werden über `https://localhost:8843` für den Realm `student`
und den Client `student-client` bezogen. Der Issuer bleibt im Container gleich;
dort wird nur JWKS über `https://keycloak:8443` abgerufen. Der Verifier prüft
Signatur, Gültigkeit, Issuer, Audience und Client-Zuordnung. Nur Client-Rollen
unter `resource_access.student-client.roles` erteilen Zugriff.

### Logging

Pino protokolliert HTTP-Methode, Pfad ohne Query und Status; Prometheus-Abfragen
auf Level `debug`. Lokal sind zusätzlich JSON-Logs unter `log/server.log`
aktiviert, im App-Container erfolgt die Ausgabe als JSON auf der Konsole.

## Docker-Image

Das Multi-Stage-Image basiert auf `dhi.io/node:26.13.0-0-debian13`, installiert
Produktionsabhängigkeiten anhand der Lockdatei und startet TypeScript direkt
mit Node als Benutzer `1000:1000`. Voraussetzung ist Registry-Zugriff auf `dhi.io`.

```powershell
docker build --tag student-v2:2026.11.0-hardened .
```

## Docker Compose

Nach der oben verlinkten Einrichtung startet der App-Einstieg alle vier Dienste:

```powershell
docker compose -f extras/compose/student/compose.yml config --quiet
docker compose -f extras/compose/student/compose.yml up -d --wait
docker compose -f extras/compose/student/compose.yml ps
docker compose -f extras/compose/student/compose.yml logs student
# Gesamten Stack stoppen, externe Volumes erhalten:
docker compose -f extras/compose/student/compose.yml down
```

| Dienst | Aufgabe |
|---|---|
| `student` | App auf `https://localhost:3000` |
| `postgres` | RC1-Datenbank für Studierende, Host-Port 5432 |
| `keycloak` | Bestehender Realm auf `https://localhost:8843` |
| `keycloak-db` | Beta4-Datenbank für Keycloak, ohne Host-Port |

Alle Einstiegspunkte verwenden das Compose-Projekt `postgres`; keinen anderen
Projektnamen mit `-p` oder `COMPOSE_PROJECT_NAME` setzen. Lokale App und
Container-App dürfen nicht gleichzeitig Port 3000 belegen. Nach Codeänderungen
das Image erneut bauen. Während die Container-App läuft, den gemeinsamen
App-Einstieg zum Verwalten des Stacks verwenden.

Konfiguration, Passwörter und TLS-Dateien werden read-only eingebunden. Die App
läuft mit schreibgeschütztem Dateisystem und ohne Linux-Capabilities. Ihr
Healthcheck prüft Readiness. Mit `populate = false` ist der Dev-Endpunkt im
App-Container abgeschaltet.

## Schnittstellen

Lesen und Health sind öffentlich. Schreibzugriffe benötigen
`Authorization: Bearer <Access-Token>`. CORS-Preflights benötigen kein Token.

| Endpunkt | Berechtigung und Antwort |
|---|---|
| `GET /rest/:id` | Öffentlich; 200 mit StudentDTO und `ETag`, bei exaktem `If-None-Match` 304 |
| `GET /rest?nachname=muster&page=1&size=5` | Öffentlich; 200 mit `content` und `page` |
| `POST /rest` | `admin` oder `student`; 201 mit `Location` |
| `PUT /rest/:id` | `admin` oder `student`; vollständiger Body und `If-Match`, 204 mit neuem `ETag` |
| `DELETE /rest/:id` | `admin`; 204, auch bei unbekannter oder ungültiger ID |
| `POST /graphql` | Queries öffentlich; `create`/`update` für `admin` oder `student`, `delete` für `admin` |
| `GET /health/liveness` | 200 unabhängig von externen Diensten |
| `GET /health/readiness` | DB-Abfrage erfolgreich: 200, sonst 503 |
| `GET /prometheus` | Öffentliche HTTP- und Node-Metriken |
| `QUERY /dev/db_populate` | `admin`, nur bei `populate = true`; ersetzt die Studierendendaten atomar durch CSV-Testdaten |

**Suche:** `nachname`, `vorname` und `ort` sind Teiltextsuchen ohne Unterscheidung
von Groß-/Kleinschreibung. `matrikelnummer`, `email` und `plz` werden exakt
verglichen. Filter werden mit AND kombiniert. Ungültige Filter, unbekannte IDs
und leere Seiten liefern 404.

**Paging:** Request-Seite ab 1, `page.number` in der Antwort ab 0; Standardgröße 5,
maximal 100. Ungültige Paging-Werte fallen auf den jeweiligen Standard zurück.
`page` enthält `number`, `size`, `totalElements` und `totalPages`. Zuerst werden
IDs begrenzt, danach vollständige Aggregate geladen, gemeinsam in einer lesenden
`REPEATABLE READ`-Transaktion. GraphQL liefert weiterhin eine unbeschränkte Liste.

**POST/PUT:** Beide erwarten dieselben vollständigen fachlichen Daten:

```json
{
  "matrikelnummer": "777777",
  "nachname": "Neu",
  "vorname": "Nora",
  "email": "nora.neu@h-ka.de",
  "username": "nora",
  "adresse": { "plz": "76133", "ort": "Karlsruhe" },
  "pruefungsleistungen": [
    { "modul": "Softwareengineering", "note": 1.3, "semester": "WS 2026/27" }
  ]
}
```

Zod prüft Pflichtfelder, Formate und zulässige Noten; unbekannte Felder werden
abgelehnt. Die Leistungsliste darf leer sein. IDs, Version und Zeitstempel werden
serverseitig verwaltet. PUT ersetzt Adresse und Leistungen atomar und erhöht die
Version nur bei passender Ausgangsversion. Matrikelnummer, E-Mail und Username
sind in der Datenbank eindeutig. Der Service prüft vorab; konkurrierende
Constraint-Verletzungen werden nach dem Rollback ebenfalls als Duplikate gemeldet.
Bestehende Datenbanken benötigen die
[Username-Migration](extras/compose/postgres/ReadMe.md#username-eindeutig-absichern).

Für PUT einen starken ETag wie `"0"` aus einem GET mit
`Accept-Encoding: identity` verwenden. Fehlendes `If-Match` ergibt 428,
ungültige oder veraltete Versionen 412. Bekannte Einschränkung beim GET:
`If-None-Match` wird exakt verglichen; ein durch gzip entstandener schwacher ETag
wie `W/"0"` ergibt deshalb 200 statt 304.

REST-POST/PUT akzeptieren nur unkomprimierte Bodies (ohne `Content-Encoding`
oder mit `identity`), sonst 415. Ungültiges JSON ergibt 400, ungültige Daten oder
Duplikate 422, auch bei gleichzeitigen Schreibzugriffen. Fehlende/ungültige Tokens ergeben 401, fehlende
Rollen 403 und nicht verfügbare Signaturschlüssel 503. Diese Fehler verwenden
Problem Details; 404 und unerwartete 500 liefern einfache JSON-Fehlermeldungen.

**GraphQL:** Das [Schema](src/student/graphql/schema.mts) beschreibt Queries und
Mutationen. IDs bestehen aus Dezimalziffern; auch `update` lehnt Schreibweisen
wie `"5e1"` vor dem Service-Aufruf ab. Resolver-Fehler stehen im Feld `errors`
mit `BAD_USER_INPUT`, `UNAUTHENTICATED` oder `FORBIDDEN`; interne Details werden
maskiert.

```graphql
{
  student(id: "20") { id nachname adresse { ort } }
  studenten(input: { nachname: "muster" }) { id vorname }
}
```

## Prüfungen

```powershell
pnpm run lint
pnpm run fmt:check
pnpm run typecheck
pnpm run test:run
```

Die Unit-Tests benötigen keine laufende App, DB oder Keycloak. GitHub Actions
führt diese vier Prüfungen nach Installation mit `--frozen-lockfile` aus.
`pnpm run fmt` formatiert, `pnpm test` startet den Unit-Test-Watch-Modus.

### Integrationstests und Bruno

Beide benötigen das Backend, eine lokale App mit `populate = true`, passende
TLS-Zertifikate und vorhandene Testbenutzer. Nur die vorgesehene RC1-Testdatenbank
verwenden: **Die Testläufe ersetzen vorhandene Studierendendaten.** Die
Container-App mit deaktiviertem Dev-Endpunkt eignet sich dafür nicht.

Falls noch nicht vorhanden, `test/integration/.env.example` nach
`test/integration/.env` kopieren und bestehende Zugangsdaten eintragen.
Für Bruno dieselben Werte in `extras/bruno/student/.env` hinterlegen. Beide
Dateien bleiben lokal; keine bestehenden Dateien überschreiben.

```powershell
# Bei laufendem Backend und lokaler App, in einer zweiten PowerShell:
pnpm run test:integration

Push-Location extras/bruno/student
pnpm dlx @usebruno/cli@4.3.0 run -r --cacert ../../../src/config/tls/certificate.crt --noproxy --reporter-skip-all-headers --reporter-skip-body
Pop-Location
```

Vitest lädt die CSV-Daten vor und nach den Tests und meldet Testsitzungen ab.
Der Dev-Reset führt `reset-data.sql` und `copy-csv.sql` in einer gemeinsamen
Admin-Transaktion aus. `TRUNCATE … RESTART IDENTITY` und alle CSV-Importe werden
bei einem Fehler zusammen zurückgerollt, einschließlich der Sequenzen.
Die Tabellen müssen bereits eingerichtet sein; Struktur und Berechtigungen bleiben erhalten.

Bruno-Reihenfolge: **Keycloak → Dev → Health → REST → GraphQL → Security → Abschluss**.
In der Bruno-App die Collection `extras/bruno/student` öffnen und das App-Zertifikat
als CA hinterlegen. Nach Einzelanfragen ebenfalls den Ordner `Abschluss` ausführen;
nach abgebrochenen Läufen Testdaten und Sitzungen kontrollieren. Keine Reports mit
Tokens, Login-Bodies oder Zugangsdaten speichern.

### Lasttest mit k6

[test/lasttest/script.ts](test/lasttest/script.ts) prüft REST und GraphQL mit bis
zu 40 virtuellen Benutzern. Es verwendet `test/integration/.env`, setzt Testdaten
vor und nach dem Lauf zurück und meldet die Testsitzung ab. Auch nach Resetfehlern
wird der Logout versucht; nur HTTP 204 bestätigt die Abmeldung. Es gelten
dieselben Voraussetzungen wie für Integrationstests.

```powershell
Push-Location test/lasttest
C:\Zimmermann\k6\k6.exe run script.ts
Pop-Location
```

Erwartete 404-Antworten zählen zu `http_req_failed`. Das Skript lädt `expect` von
`jslib.k6.io` und deaktiviert die TLS-Zertifikatsprüfung für diesen lokalen Lasttest.

### SonarQube und Abhängigkeitsprüfung

```powershell
docker compose -f extras/compose/sonarqube/compose.yml up -d
pnpm run sonar
pnpm audit
pnpm audit --prod
pnpm run dependency-check
```

SonarQube läuft unter <http://localhost:9000>; der Scanner unter
`C:\Zimmermann\sonar-scanner` benötigt `SONAR_TOKEN`. OWASP Dependency Check
unter `C:\Zimmermann\dependency-check` benötigt `NVD_API_KEY` und unter Windows
`PNPM_HOME`. Variablen lokal setzen, Tokens nicht versionieren. Der OWASP-Bericht
`dependency-check-report.html` ist ignoriert; begründete Ausnahmen stehen in
[scripts/dependency-check-suppression.xml](scripts/dependency-check-suppression.xml).
Beide Scanner-Skripte geben Fehlercodes an den aufrufenden Prozess weiter;
Startfehler und Abbrüche ohne numerischen Fehlercode liefern Exitcode 1.
Gezielte Overrides in `pnpm-workspace.yaml` sichern `minimatch` und `cross-spawn`
in den ESLint-Abhängigkeiten ab; bei Updates ihrer Elternpakete erneut prüfen.

## Monitoring

Bei laufender App sammelt Prometheus HTTP-Anzahl und -Dauer nach Methode,
Routenmuster und Status sowie Node-Metriken. IDs erzeugen keine eigenen Zeitreihen.
Grafana verwendet Prometheus als vorkonfigurierte Datenquelle.
Der veröffentlichte Grafana-Port ist an `127.0.0.1` gebunden; der anonyme
Admin-Zugang dient ausschließlich der lokalen Entwicklung.

```powershell
# Nur falls noch nicht vorhanden:
if (-not (Test-Path extras/compose/prometheus-grafana/grafana.db)) {
    New-Item -ItemType File extras/compose/prometheus-grafana/grafana.db
}
docker compose -f extras/compose/prometheus-grafana/compose.yml up -d --wait
# Nach der Nutzung:
docker compose -f extras/compose/prometheus-grafana/compose.yml down
```

Prometheus: <http://localhost:9090>, Zielstatus: <http://localhost:9090/targets>,
Grafana: <http://localhost:3333>. In Grafana einmalig Dashboard **11159** importieren
und die Datenquelle **Prometheus** wählen. Daten liegen lokal in den ignorierten
Bind Mounts `prometheus-data/` und `grafana.db`.

## Dokumentation und Entwicklung

Das [Projekthandbuch](extras/doc/projekthandbuch.adoc) beschreibt Architektur,
Schnittstellen und Datenmodell mit PlantUML-Diagrammen.

```powershell
pnpm run asciidoctor
```

Ergebnis: `extras/doc/html/projekthandbuch.html` (ignoriert). Diagramme werden über
`kroki.io` eingebunden; für ihre Anzeige ist eine Internetverbindung erforderlich.

Features entstehen auf eigenen Branches von einem aktuellen `main`; kleine,
zusammenhängende Commits bleiben bis zum geprüften Abschluss auf diesem Branch.
Commit-Messages folgen Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`).
Offene Arbeiten und Abgabestatus stehen in den
[GitHub-Issues](https://github.com/Freud170/student-v2/issues).

Team: [@Freud170](https://github.com/Freud170), [@JM01332](https://github.com/JM01332).
