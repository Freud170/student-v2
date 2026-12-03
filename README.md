# Student

[![CI](https://github.com/Freud170/student-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/Freud170/student-v2/actions/workflows/ci.yml)

Appserver zur Verwaltung von Studierenden, Adressen (1:1) und Prüfungsleistungen
(1:N) für das Modul Software Engineering an der Hochschule Karlsruhe.
`Student` ist das zentrale Aggregate; REST und GraphQL nutzen dieselben Services.

TypeScript/Node, Hono/Zod, Drizzle/PostgreSQL, GraphQL Yoga, Keycloak/jose,
TOML/Pino und Docker Compose bilden die Anwendung. Prüfungen erfolgen mit
Vitest, Bruno, k6, Oxlint/Oxfmt, GitHub Actions, SonarQube und OWASP Dependency Check.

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

[Lokale TOML-Datei](src/config/config.toml) und
[Container-TOML](extras/compose/student/config.toml) enthalten Server/TLS,
Datenbank/Pool, Keycloak, Logging und CORS. c12 liest die Datei, Zod prüft die Werte.
Relative Pfade gelten ab dem Projektverzeichnis; Zugangsdaten kommen aus lokalen Dateien.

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

Der App-Einstieg startet `student`, `postgres` (RC1), `keycloak` und `keycloak-db`
(Beta4 ohne Host-Port). Nach der oben verlinkten Einrichtung:

```powershell
docker compose -f extras/compose/student/compose.yml config --quiet
docker compose -f extras/compose/student/compose.yml up -d --wait
docker compose -f extras/compose/student/compose.yml ps
docker compose -f extras/compose/student/compose.yml logs student
# Gesamten Stack stoppen, externe Volumes erhalten:
docker compose -f extras/compose/student/compose.yml down
```

Alle App-/Backend-Einstiege verwenden das Compose-Projekt `postgres`; keinen anderen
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
`page` enthält `number`, `size`, `totalElements` und `totalPages`.
Jede Seite enthält vollständige Aggregate; GraphQL liefert eine unbeschränkte Liste.

**POST/PUT:** Vollständige fachliche Daten gemäß
[Schreibdaten im Handbuch](extras/doc/projekthandbuch.adoc#schreibdaten);
unbekannte Felder werden abgelehnt, Leistungen dürfen leer sein.
PUT ersetzt das Aggregate atomar. Matrikelnummer, E-Mail und Username sind auch
bei parallelem Schreiben eindeutig. Bestehende Datenbanken benötigen gegebenenfalls die
[Username-Migration](extras/compose/postgres/ReadMe.md#username-eindeutig-absichern).

Für PUT einen starken ETag wie `"0"` aus einem GET mit
`Accept-Encoding: identity` verwenden. Fehlendes `If-Match` ergibt 428,
ungültige oder veraltete Versionen 412. Bekannte Einschränkung beim GET:
`If-None-Match` wird exakt verglichen; ein durch gzip entstandener schwacher ETag
wie `W/"0"` ergibt deshalb 200 statt 304.

REST-POST/PUT akzeptieren nur unkomprimierte Bodies (ohne `Content-Encoding`
oder mit `identity`), sonst 415. Ungültiges JSON ergibt 400, ungültige Daten oder
Duplikate 422. Fehlende/ungültige Tokens ergeben 401, fehlende
Rollen 403 und nicht verfügbare Signaturschlüssel 503. Diese Fehler verwenden
Problem Details; 404 und unerwartete 500 liefern einfache JSON-Fehlermeldungen.

**GraphQL:** Queries und Mutationen stehen im [Schema](src/student/graphql/schema.mts).
IDs bestehen aus Dezimalziffern. Bekannte Resolver-Fehler stehen im Feld `errors`
mit `BAD_USER_INPUT`, `UNAUTHENTICATED` oder `FORBIDDEN`; interne Details werden
auch bei `NODE_ENV=development` maskiert.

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

Vitest lädt CSV-Daten vor/nach den Tests und meldet Testsitzungen ab. Reset und
Import bilden eine gemeinsame Transaktion; Fehler rollen Daten und Sequenzen zurück.
Tabellen müssen bereits eingerichtet sein, Struktur und Rechte bleiben erhalten.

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
Anführungszeichen, Kommentare und `export` in der gemeinsamen `.env` werden
wie bei den Integrationstests verarbeitet.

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

SonarQube: <http://localhost:9000>. Der Scanner in `C:\Zimmermann\sonar-scanner`
benötigt `SONAR_TOKEN`; OWASP in `C:\Zimmermann\dependency-check` benötigt
`NVD_API_KEY` und unter Windows `PNPM_HOME`. Tokens bleiben lokal, der OWASP-Bericht
ist ignoriert. Begründete Ausnahmen stehen in der
[Suppression-Datei](scripts/dependency-check-suppression.xml).
Scanner-Fehler liefern einen Fehler-Exitcode. Die gezielten ESLint-Overrides für
`minimatch` und `cross-spawn` in `pnpm-workspace.yaml` bei Elternpaket-Updates erneut prüfen.

## Monitoring

Prometheus erfasst HTTP-Anzahl/-Dauer pro Routenmuster sowie Node-Metriken.
Grafanas anonymer Admin-Zugang dient der lokalen Entwicklung;
der veröffentlichte Port ist an `127.0.0.1` gebunden.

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
