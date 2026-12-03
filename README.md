# Student

[![CI](https://github.com/Freud170/student-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/Freud170/student-v2/actions/workflows/ci.yml)

Appserver mit Hono zur Verwaltung von Studierendendaten (Aufgabe 3 im Modul
Software Engineering, Hochschule Karlsruhe).

Fachlich entspricht das Projekt unserer Aufgabe 1 (`student`, FastAPI).
Die Umsetzung verwendet TypeScript, Hono und Drizzle.

## Überblick (geplant)

| Bereich | Technik |
|---|---|
| Sprache, Projekt | TypeScript, Node, pnpm |
| Web | Hono mit REST und GraphQL (GraphQL Yoga), Validierung mit Zod |
| Datenbank | PostgreSQL, OR-Mapping mit Drizzle |
| Security | Keycloak (OIDC/OAuth 2), HTTPS, Security-Header |
| Tests | Vitest mit Fetch API, Bruno, Grafana k6 |
| Qualität | Oxlint, Oxfmt, GitHub Actions, SonarQube, OWASP Dependency Check |
| Betrieb, Doku | Pino, Docker und Docker Compose, Prometheus und Grafana, AsciiDoctor mit PlantUML |

## Datenmodell

- **Student:** id, version, matrikelnummer (6-stellig, eindeutig), nachname, vorname,
  email (eindeutig), username, erzeugt, aktualisiert
- **Adresse** (1:1): plz, ort
- **Prüfungsleistung** (1:N): modul, note (nur zulässige Notenstufen), semester

Rollen: `admin` und `student`.

## Schnellstart

Voraussetzungen: Node `^26.13.0` und
pnpm `^12.19.0` (jeweils innerhalb derselben Hauptversion). Eine unpassende
pnpm-Version führt zum Abbruch, siehe `pmOnFail` in `pnpm-workspace.yaml`.

```powershell
pnpm install
pnpm run dev       # HTTPS unter https://localhost:3000 mit Watch-Modus
# Alternativ: pnpm start ohne Watch-Modus; beenden mit Strg+C
```

`pnpm run hello` bleibt als Alias fuer den Watch-Modus verfuegbar. Vor dem Start
muss Port 3000 frei sein, insbesondere darf dort nicht bereits die Anwendung aus
der ersten Abgabe laufen. Beim Start werden die DB-Passwortdatei und das
oeffentliche DB-Zertifikat aus `[db]` gelesen und der Verbindungspool erzeugt.
Verbindungen entstehen erst bei einer DB-Abfrage, beispielsweise durch Readiness.
Greeting und Liveness benoetigen keine DB-Verbindung. Geschuetzte Anfragen
benoetigen Keycloak; der Start laedt keine Daten oder Benutzer nach.

Der Server läuft nur mit HTTPS (HTTP/2 und TLS 1.3, zusätzlich HTTP/1.1 für Bruno).
Zertifikat und privater Schlüssel liegen in `src/config/tls/`. Das Zertifikat ist
selbstsigniert (Browser-Warnung in der Entwicklung bestätigen), der private Schlüssel
liegt deshalb bewusst im Repository.

## Datenbank

PostgreSQL 19rc1 läuft als Docker-Container mit TLS (Datenbank, DB-User und Schema
`student`, eigene Volumes `*_student_v2`). Die einmalige Einrichtung steht in
[extras/compose/postgres/ReadMe.md](extras/compose/postgres/ReadMe.md), danach:

```powershell
cd extras\compose\postgres
docker compose up -d      # starten; beenden mit docker compose down
```

Die Anwendung stellt einen Drizzle-Client im DI-Container bereit; Readiness
prueft damit die Datenbankverbindung. Die Tabellendefinitionen
liegen in `extras/compose/postgres/init/student/sql/create-table.sql` und setzen
das eingerichtete Schema `student` sowie den Tablespace `studentspace` voraus.
Das Skript legt die Tabellen `student`, `adresse` und `pruefungsleistung` mit
Constraints und Indizes an. IDs werden ab 1000 generiert; die Version beginnt
bei 0. Matrikelnummer und E-Mail sind eindeutig, Matrikelnummer und PLZ werden
auf ihr Ziffernformat geprueft, Noten auf die zulaessigen Notenstufen.
Die Fremdschluessel loeschen Adresse und Pruefungsleistungen beim Loeschen eines
Studierenden mit. Ein eindeutiger Fremdschluessel begrenzt die Adresse auf
hoechstens eine pro Student; die Existenz einer Adresse erzwingt er nicht.

Das Skript wird nicht beim App-Start ausgefuehrt. `IF NOT EXISTS` legt fehlende
Tabellen und Indizes an, gleicht aber bestehende Definitionen nicht ab und ersetzt
keine Migration.

Unter `extras/compose/postgres/init/student/csv` liegen 5 Studierende,
5 Adressen und 6 Pruefungsleistungen als CSV-Testdaten. `sql/copy-csv.sql` im
benachbarten SQL-Verzeichnis importiert sie in dieser Reihenfolge mit expliziten
Spaltenlisten. Die festen IDs liegen unter 1000 und kollidieren deshalb nicht
mit den ab 1000 generierten IDs. Der Import setzt leere Tabellen voraus und wird
mit Fehlerabbruch in einer gemeinsamen Transaktion ausgefuehrt; die Befehle
stehen in der PostgreSQL-Anleitung. Er legt keine Keycloak-Benutzer an.
Zum wiederholbaren Neuladen werden `sql/reset-data.sql` und `sql/copy-csv.sql`
gemeinsam in einer Transaktion aufgerufen. Dabei werden ausschliesslich die drei
Studierendentabellen geleert und ihre Identity-Sequenzen zurueckgesetzt.
Der Ablauf ist gegen PostgreSQL 19rc1 geprueft: zwei Neuladevorgaenge liefern
denselben Datenbestand und Sequenzstand. Ein absichtlich fehlerhafter Import
laesst den vorherigen Bestand einschliesslich Sequenzen unveraendert.
Der Aufruf erfolgt manuell in der getrennten Testdatenbank; die Anleitung steht
unter [Testdaten neu laden](extras/compose/postgres/ReadMe.md#testdaten-wiederholbar-neu-laden).

## Container-Konfiguration

`extras/compose/student/config.toml` bereitet den Betrieb der Anwendung im
Container vor. Die Datei wird dort read-only als `config.toml` neben dem
Konfigurationsmodul eingebunden. Sie verwendet dasselbe Zod-Schema wie die
lokale Konfiguration in `src/config/config.toml`.

PostgreSQL wird im gemeinsamen Container-Netzwerk unter `postgres:5432`
angesprochen. Datenbank und Benutzer bleiben `student`. Die TLS-Verbindung
prueft weiterhin CA und Hostnamen und verwendet TLS 1.3. Das eingebundene
DB-Zertifikat muss zum tatsaechlich laufenden PostgreSQL-Server passen.

Folgende Dateien muessen zur Laufzeit read-only eingebunden und fuer den
App-Benutzer lesbar sein:

| Datei | Pfad im App-Container |
|---|---|
| Privater HTTPS-Schluessel der Anwendung | `/run/secrets/student-key.pem` |
| HTTPS-Zertifikat der Anwendung | `/run/config/student-certificate.crt` |
| Passwort des DB-Benutzers `student` | `/run/secrets/student-db-password` |
| Vertrauenswuerdiges oeffentliches PostgreSQL-Zertifikat | `/run/config/postgres-ca.crt` |

Die TOML-Datei enthaelt nur Pfade, keine Zugangsdaten oder Schluessel.
Logausgaben erfolgen als JSON auf der Konsole, ohne Logdateien oder
Pretty-Formatierung. HTTPS lauscht auf Port 3000 und erlaubt auch HTTP/1.1.
Mit `populate = false` ist `/dev/db_populate` nicht registriert; ein
DB-Superuser-Passwort wird fuer diesen Betrieb nicht benoetigt.

Das Image enthaelt diese Container-Konfiguration bereits unter
`/opt/app/src/config/config.toml`. Eine angepasste Datei kann dort read-only
eingebunden werden. Die lokale Startkonfiguration bleibt unveraendert.
Die Compose-Einbindung fuer Anwendung, PostgreSQL und Keycloak steht unter
[Docker Compose](#docker-compose).

## Docker-Image

Das Multi-Stage-Dockerfile installiert mit pnpm `12.19.0` ausschliesslich
Produktionsabhaengigkeiten anhand der Lockdatei. Das Laufzeitimage basiert auf
`dhi.io/node:26.13.0-0-debian13` und startet `node src/index.mts` als Benutzer
`1000:1000`. Node fuehrt die TypeScript-Dateien direkt aus; ein separater
Kompilierungsschritt ist nicht erforderlich. Die Typpruefung erfolgt mit
`pnpm run typecheck` und in CI.

`.dockerignore` begrenzt den Build-Kontext auf die benoetigten Dateien.
Lokale Zugangsdaten, TLS-Schluessel, Tests, Logs und lokale `node_modules`
werden nicht uebernommen. Die Dateien aus der Tabelle oben werden erst beim
Start eingebunden. Der Node-Healthcheck prueft `/health/readiness` mit dem
eingebundenen HTTPS-Zertifikat als Vertrauensanker; er benoetigt keine Shell.

Pruefung und Build aus dem Projektverzeichnis (Docker muss laufen; fuer
`dhi.io` muss der Registry-Zugriff eingerichtet sein):

```powershell
Get-Content Dockerfile | docker run --rm --interactive hadolint/hadolint:v2.15.1-debian
docker build --tag student-v2:2026.11.0-hardened .
```

Zum lokalen Start muss der vorhandene PostgreSQL-19rc1-Container mit den
`*_student_v2`-Volumes im Netzwerk `acme-network` unter `postgres` erreichbar
sein. Port 3000 muss frei sein. Vorher Container, Volumes und Zertifikate nach
der PostgreSQL-Anleitung pruefen; keine Datenbank neu initialisieren.
Das lokale DB-Zertifikat muss dem laufenden Server entsprechen.

```powershell
$projectDir = (Get-Location).Path
docker run --detach --name student-v2-app --read-only --cap-drop ALL `
  --security-opt no-new-privileges --network acme-network `
  --publish 127.0.0.1:3000:3000 `
  --mount "type=bind,source=$projectDir/src/config/tls/key.pem,target=/run/secrets/student-key.pem,readonly" `
  --mount "type=bind,source=$projectDir/src/config/tls/certificate.crt,target=/run/config/student-certificate.crt,readonly" `
  --mount "type=bind,source=$projectDir/extras/compose/postgres/password.txt,target=/run/secrets/student-db-password,readonly" `
  --mount "type=bind,source=$projectDir/extras/compose/postgres/init/tls/server.crt,target=/run/config/postgres-ca.crt,readonly" `
  student-v2:2026.11.0-hardened
docker inspect student-v2-app --format '{{.State.Health.Status}}'
docker logs student-v2-app
docker stop --timeout 15 student-v2-app
docker rm student-v2-app
```

Der Start laedt keine Testdaten. `docker stop` sendet SIGTERM an Node;
die Anwendung schliesst HTTP-Verbindungen und DB-Pool geordnet.

Geprueft: Hadolint, Image-Build, Laufzeit als `1000:1000` mit
schreibgeschuetztem Dateisystem, Docker-Healthcheck (`healthy`), HTTPS mit
Zertifikatspruefung und TLS 1.3 ueber HTTP/1.1 und HTTP/2, Liveness, Readiness
sowie lesende REST-Aufrufe. SIGTERM beendet die Anwendung mit Exitcode 0.
Die Pruefsummen aller drei Datenbanktabellen blieben unveraendert. Der
Testcontainer wurde anschliessend entfernt; PostgreSQL blieb in Betrieb.

## Docker Compose

`extras/compose/student/compose.yml` startet die Anwendung zusammen mit
PostgreSQL und dem vorhandenen Keycloak. Der App-Einstieg bindet
`../backend/compose.yml` ein. Alle Einstiegspunkte nutzen
das bestehende Compose-Projekt `postgres`; RC1 bleibt im `acme-network`.
So wird eine bereits aus `extras/compose/postgres` gestartete Datenbank
wiederverwendet. Keine abweichenden Projektnamen mit `-p` oder
`COMPOSE_PROJECT_NAME` verwenden.

Der Stack verwendet zwei getrennte PostgreSQL-Instanzen:

| Dienst | Image | Daten und Verbindung |
|---|---|---|
| `student` | `student-v2:2026.11.0-hardened` | App an RC1; HTTPS auf localhost:3000 |
| `postgres` | `postgres:19rc1-trixie` | `*_student_v2`-Volumes; bisheriger Port 5432 |
| `keycloak` | `dhi.io/keycloak:26.7.4-debian13` | Bestehender Realm; HTTPS auf localhost:8843 |
| `keycloak-db` | `postgres:19beta4-trixie` | Alte `pg_data`, `pg_tablespace`, `pg_init`; kein Host-Port |

Keycloak speichert Realm, Clients und Benutzer in der bisherigen Beta4-Datenbank.
Der Container `student-v2-keycloak-db` startet diesen vorhandenen Cluster ohne
Initialisierung oder Migration. Die Instanzen haben eigene Datenbanknetze:
Die App erreicht RC1 als `postgres` im `acme-network`, Keycloak erreicht Beta4
als `postgres` im internen `keycloak-db-network`. So passt jeweils der bestehende
TLS-Hostname. App und Keycloak teilen zusaetzlich das `keycloak-network`.
Keycloak ist nicht am `acme-network`, die App nicht am `keycloak-db-network`.

Voraussetzungen sind die oben genannten lokalen Images, beide eingerichteten
PostgreSQL-Datenbestaende, `kc_data`/`kc_tls`, die oben genannten TLS-Dateien und
die lokale Keycloak-`.env`. Vorbereitung und Wiederverwendung stehen in der
[Keycloak-Betriebsanleitung](extras/compose/keycloak/ReadMe.md).
Vor dem Start Container und Volume-Zuordnung nach der
[PostgreSQL-Anleitung](extras/compose/postgres/ReadMe.md) pruefen. Insbesondere
darf `postgres` auf Port 5432 nicht zur ersten Abgabe gehoeren; Port 3000 muss
frei sein. Fuer Keycloak muessen 8880, 8843 und 9990 frei sein. Die erste Abgabe
darf die alten PostgreSQL- oder Keycloak-Volumes nicht gleichzeitig verwenden.
Das eingebundene DB-Zertifikat muss zu beiden PostgreSQL-Servern passen;
im vorhandenen Bestand sind ihre Zertifikate identisch.

Aus dem Projektverzeichnis:

```powershell
docker compose -f extras/compose/student/compose.yml config --quiet
docker compose -f extras/compose/student/compose.yml up -d --wait
docker compose -f extras/compose/student/compose.yml ps
docker compose -f extras/compose/student/compose.yml logs student
```

Keycloak wartet auf seine Datenbank, die Anwendung auf RC1 und Keycloak.
`--wait` wartet auch auf den Readiness-Healthcheck des App-Images. Der
Keycloak-Healthcheck prueft den HTTPS-Endpunkt mit Zertifikats- und
Hostnamenpruefung und verlangt HTTP 200. HTTPS der Anwendung ist unter
`https://localhost:3000` erreichbar; der App-Port wird nur an `127.0.0.1`
veroeffentlicht. Das lokale Image wird nicht automatisch gebaut oder aus einer
Registry geladen. Nach Codeaenderungen zuerst das Image erneut bauen.

Compose bindet Container-TOML, HTTPS-Schluessel, beide Zertifikate und das
DB-Passwort read-only ein. Fehlende Bind-Dateien werden nicht als Verzeichnisse
angelegt. Die Anwendung laeuft als Image-Benutzer `1000:1000` mit
schreibgeschuetztem Dateisystem, ohne Linux-Capabilities und mit
`no-new-privileges`. Logs gehen als JSON an die Konsole; Testdaten werden nicht
neu geladen. Fuer SIGTERM und das geordnete Schliessen bleiben 15 Sekunden.

Nur die Anwendung stoppen und ihren Container entfernen, PostgreSQL weiterlaufen
lassen:

```powershell
docker compose -f extras/compose/student/compose.yml stop student
docker compose -f extras/compose/student/compose.yml rm -f student
```

Den gesamten Stack stoppen und Container sowie Netzwerk entfernen:

```powershell
docker compose -f extras/compose/student/compose.yml down
```

Alle externen Daten- und TLS-Volumes bleiben erhalten. Solange die App laeuft,
den gemeinsamen App-Einstieg fuer den Stack verwenden; `down` in einem
Backend-Unterverzeichnis wuerde benoetigte Dienste stoppen. Vor dem Wechsel
zur ersten Abgabe den gesamten Stack stoppen und seine Container entfernen.
POST und der Dev-Endpunkt verwenden den Token-Verifier und die Rollen-Middleware.
GET/HEAD sowie Health bleiben ohne Token erreichbar.

Geprueft sind vier gesunde Dienste, App-HTTPS mit TLS 1.3 ueber HTTP/1.1 und
HTTP/2, Liveness, Readiness, vollstaendige REST-Aggregate sowie ETag/304 und 404.
Keycloak-Readiness, OIDC-Discovery, JWKS und der Zugriff aus dem App-Container
funktionieren mit geprueften Zertifikaten; eine fremde CA wird abgelehnt.
Die echten Keycloak-DB-Verbindungen verwenden TLS 1.3 mit `verify-full`.
RC1 lief dabei ohne Neustart weiter. Beide Studierendenbestaende und 98
Keycloak-Tabellen (u.a. Realms, Clients, Benutzer und Credentials) blieben
unveraendert. Keycloak bereinigte im normalen Betrieb elf gespeicherte
Sitzungen aus `offline_user_session` und `offline_client_session`.
Der geordnete SIGTERM-Shutdown ist geprueft: App und Beta4-PostgreSQL endeten
mit Exitcode 0, Keycloak mit 143 und protokolliertem vollstaendigem Shutdown.
Die regulaeren Integrationstests laden Testdaten neu und gehoeren nicht zu
dieser lesenden Compose-Pruefung.

## Keycloak-Konfiguration

Der TOML-Abschnitt `[keycloak]` wird beim Laden mit Zod validiert und vom
Token-Verifier verwendet. Die Rollen-Middleware schuetzt POST und den
Dev-Endpunkt anhand der Client-Rollen in verifizierten Access-Tokens (#30/#31).

| Einstellung | Lokaler App-Start | App im Compose-Stack |
|---|---|---|
| `issuer` | `https://localhost:8843/realms/student` | identisch |
| `jwksUri` | `https://localhost:8843/realms/student/protocol/openid-connect/certs` | `https://keycloak:8443/realms/student/protocol/openid-connect/certs` |
| `clientId` | `student-client` | identisch |
| `audience` | `["account"]` | identisch |
| `caFile` | `src/config/tls/certificate.crt` | `/run/config/student-certificate.crt` |

Tokens sollen ueber `https://localhost:8843` bezogen werden. Ihr erwarteter
Issuer bleibt auch fuer die App im Container dieser externe Name; nur der
Abruf der oeffentlichen Signaturschluessel verwendet die interne Adresse.
Bei einem anderen Realm oder Zugang beide URLs explizit konfigurieren.
HTTPS-URLs mit Zugangsdaten, Query oder Fragment sowie leere Client-IDs,
Audience-Listen/-Eintraege und Zertifikatspfade werden abgelehnt.
Die Audience `account` ist mit echten Access-Tokens bestaetigt: Studierende
haben `aud = "account"`, der Administrator `aud = ["realm-management", "account"]`.
Beide Token-Typen enthalten `azp = "student-client"` und `typ = "Bearer"`.

Das vorhandene App-Zertifikat stimmt per SHA-256 mit `kc_cert` im Volume
`kc_tls` ueberein und deckt `localhost` sowie `keycloak` ab. Der bestehende
read-only Mount reicht deshalb als Vertrauensanker. Bei einer spaeteren
Trennung der Zertifikate muss `caFile` auf das Keycloak-Zertifikat zeigen.
Die Konfigurationsvalidierung liest die Zertifikatsdatei noch nicht und
stellt keine Netzwerkverbindung her. Der Verifier liest das Zertifikat erst
beim ersten Schluesselabruf und verwendet es ausschliesslich fuer diese Verbindung.

Realm, Client, Client-Rollen `admin`/`student` und Benutzer werden aus dem
vorhandenen Keycloak weiterverwendet. Fuer die Pruefung von Signaturen ist
kein Client-Secret vorgesehen. Ein Token-Bezug fuer Tests wird gesondert
angebunden; Zugangsdaten gehoeren nicht in TOML oder Logs.

### Token-Verifier

`createContainer` erzeugt eine gemeinsame `tokenVerifier`-Instanz.
`verify(token)` prueft mit `jose` 6.2.15 die RS256-Signatur, den JWT-Header-Typ,
Issuer, Audience und die Pflicht-Claims `exp`, `iat` und `sub`. Abgelaufene,
noch nicht gueltige oder in der Zukunft ausgestellte Tokens werden abgelehnt.
Zusaetzlich werden `typ = "Bearer"`, `azp = "student-client"` und ein
nichtleeres Subject verlangt. ID- und Refresh-Tokens sind keine Access-Tokens.
Die Methode liefert nur erfolgreich verifizierte Claims zurueck; die
Rollenentscheidung bleibt der nachfolgenden Middleware vorbehalten.

JWKS werden ausschliesslich von der konfigurierten HTTPS-Adresse geladen,
mit CA- und Hostnamenpruefung sowie TLS 1.3. Redirects werden abgelehnt,
Antworten auf 1 MiB begrenzt. Der jose-Cache gilt pro Verifier: maximal zehn
Minuten, fuenf Sekunden Abruf-Timeout und 30 Sekunden Mindestabstand fuer
erneutes Laden bei unbekannter Schluessel-ID. Parallele Abrufe werden gebuendelt.
Es werden keine Keep-Alive-Verbindungen offengehalten.

Ungueltige Tokens ergeben `UnauthorizedError`; nicht abrufbare oder unbrauchbare
Schluessel ergeben `KeycloakUnavailableError`. Die Fehler enthalten weder Tokens
noch Claims oder urspruengliche JOSE-Payloads. Die zentrale Fehlerbehandlung
bildet sie auf 401 bzw. 503 ab; fehlende Rollen ergeben 403.

Geprueft sind lokale RSA- und HTTPS-Tests sowie echte Access-Tokens fuer die
vorhandenen Rollen `admin` und `student`. Die Live-Pruefung bestaetigt Discovery,
TLS 1.3 und die Ablehnung falscher Issuer/Audiences, fremder CA, manipulierter
Signaturen und ID-Tokens. Beide Testanmeldungen wurden ausgeloggt; alle 100
Keycloak-Tabellen und die drei Studierendentabellen der Beta4-Datenbank hatten
anschliessend identische Pruefsummen. Die dafuer gestarteten Dienste wurden
beendet und die Testcontainer entfernt. Die RC1-Datenbank wurde nicht gestartet.

### Rollen und Endpunktschutz

| Endpunkt | Erforderliche Berechtigung |
|---|---|
| `POST /rest` | Client-Rolle `admin` oder `student` |
| `PUT /rest/:id` | Client-Rolle `admin` oder `student` |
| `DELETE /rest/:id` | Client-Rolle `admin` |
| GraphQL-Mutationen `create`/`update` | Client-Rolle `admin` oder `student` |
| GraphQL-Mutation `delete` | Client-Rolle `admin` |
| `QUERY /dev/db_populate` | Client-Rolle `admin`; nur mit `populate = true` |
| GET/HEAD fuer `/`, `/rest`, `/rest/:id` und Health | Oeffentlich |
| `GET /prometheus` (Metriken fuer Prometheus) | Oeffentlich |
| CORS-Preflight mit OPTIONS | Kein Token erforderlich |

Geschuetzte Anfragen senden `Authorization: Bearer <Access-Token>`.
Nur Rollen unter `resource_access.student-client.roles` zaehlen;
Realm-Rollen und Rollen anderer Clients erteilen keinen Zugriff.
Die Rollenpruefung erfolgt vor JSON-Validierung, Schreibservice und DB-Neuladen.
Ein fehlendes, fehlerhaftes oder ungueltiges Token ergibt 401 mit
`WWW-Authenticate: Bearer`. Ein gueltiges Token ohne passende Client-Rolle
ergibt 403. Nicht verfuegbare oder unbrauchbare JWKS ergeben 503.
Diese Antworten verwenden `application/problem+json` und durchlaufen weiterhin
CORS, Security-Header, Antwortzeitmessung und das Logging ohne Token-Inhalte.

Die Rollen-Middleware wird mit dem gemeinsamen Verifier ueber den DI-Container
bereitgestellt. Unit-Tests pruefen die Zugriffsmatrix und stellen sicher, dass
abgelehnte Anfragen keine schreibenden Services erreichen. Integrationstests
und Bruno verwenden echte Anmeldungen der vorhandenen Testbenutzer. Passwoerter
stehen nur in ignorierten lokalen `.env`-Dateien, Tokens nur im Arbeitsspeicher.
Nach den Testlaeufen werden beide Anmeldungen bei Keycloak beendet.

Der Security-Abschluss wurde mit 243 Unit-Tests, 34 Integrationstests und der
Bruno-Collection (33 Anfragen, 73 Assertions) geprueft. Im neu gebauten
Compose-App-Container wurden echte Tokens beider Rollen ueber die interne
JWKS-Adresse akzeptiert; unautorisierte Anfragen lieferten 401 und der
deaktivierte Dev-Endpunkt 404. Die Pruefsummen aller 100 Keycloak-Tabellen
und der Studierendentabellen beider PostgreSQL-Instanzen waren danach
unveraendert. Die RC1-Fixtures wurden nach den schreibenden Tests wiederhergestellt.
Alle dafuer gestarteten Dienste und Testcontainer wurden anschliessend beendet
und entfernt; Datenvolumes und Zertifikate blieben erhalten.

## Anwendungsbasis

### Drizzle-Schema

`src/db/schema.mts` bildet die bestehenden Tabellen im Schema `student` mit
Drizzle ab. Spaltentypen, Pflichtfelder, Identity-Start bei 1000, Version 0,
Constraints, Indizes und Loeschkaskaden entsprechen der vorhandenen Datenbank.
Die Zeitstempel haben weiterhin keinen Default. `numeric(2,1)` wird als String
gelesen, die Zeitstempel als `Date`; Matrikelnummer und PLZ bleiben Strings.
`src/db/relations.mts` beschreibt die Beziehungen in beiden Richtungen:
hoechstens eine Adresse und beliebig viele Pruefungsleistungen pro Student.

Das Mapping wurde mit `drizzle-kit pull` aus der laufenden Datenbank abgeleitet
und als `.mts` aufbereitet. Drizzle Kit verwendet `drizzle.config.ts` und
`DATABASE_URL` aus der Umgebung oder einer lokal ignorierten `.env`.
Die generierten Rohdateien unter `drizzle/` bleiben lokal und sind ignoriert;
versioniert werden die aufbereiteten Module unter `src/db/`.

Zur erstmaligen Ableitung in einem frischen Checkout ohne lokales `drizzle/`
im Projektverzeichnis zuerst Container und Volumes gemaess
der [PostgreSQL-Anleitung](extras/compose/postgres/ReadMe.md) pruefen. Das lokale
oeffentliche Zertifikat muss dem Serverzertifikat entsprechen. Danach:

```powershell
$dbPassword = (Get-Content extras/compose/postgres/password.txt -Raw).Trim()
$certPath = (Resolve-Path extras/compose/postgres/init/tls/server.crt).Path
$previousDatabaseUrl = $env:DATABASE_URL
try {
    $env:DATABASE_URL = 'postgresql://student:' + [Uri]::EscapeDataString($dbPassword) + '@localhost:5432/student?schema=student&sslmode=verify-full&sslrootcert=' + [Uri]::EscapeDataString($certPath) + '&options=' + [Uri]::EscapeDataString('-c default_transaction_read_only=on')
    pnpm exec drizzle-kit pull --output json
    # Nur nach erfolgreichem Pull: Mapping gegen den lokalen DB-Snapshot pruefen.
    # Erwartet: status "no_changes".
    if ($LASTEXITCODE -eq 0) {
        pnpm exec drizzle-kit generate --explain --output json
    }
} finally {
    $env:DATABASE_URL = $previousDatabaseUrl
    $dbPassword = $null
}
```

Der Pull liest die Datenbank und schreibt ausschliesslich lokale Dateien.
`generate --explain` vergleicht das Mapping mit dem lokalen Snapshot, ohne eine
Migration anzuwenden. Die Verbindung verwendet Zertifikats- und Hostnamenpruefung
sowie ausschliesslich lesende Transaktionen. Es wird kein `push`, `migrate` oder
`pull --init` ausgefuehrt. Tabellen werden weiterhin ueber die vorhandenen
SQL-Skripte verwaltet; ein Migrationsverfahren ist noch nicht eingerichtet.

Geprueft sind Schema-Uebereinstimmung und lesende Drizzle-Abfragen ueber TLS 1.3:
5 Studierende, 5 Adressen, 6 Pruefungsleistungen, Beziehungen in beiden Richtungen,
Studierende ohne/mit mehreren Leistungen sowie die String-/Date-Abbildung.
Das war eine manuelle Integrationspruefung; Vitest bleibt ohne Datenbankzugriff.
Der Drizzle-Client der Anwendung verwendet dieses Mapping. Das Repository liest
vollstaendige Aggregate per ID oder mit kombinierbaren Suchfiltern.

### DB-Konfiguration und Verbindungspool

`[db]` in `src/config/config.toml` wird mit Zod validiert. `src/config/db.mts`
erzeugt einen `pg`-Pool und einen Drizzle-Client; beide leben so lange wie die
Anwendung. Die DB-Abhaengigkeit wird explizit an `createContainer` uebergeben.
Das Importieren der Module erzeugt keine Verbindung.

| Einstellung | Default / Bedeutung |
|---|---|
| `host`, `port` | `localhost`, `5432` |
| `database`, `user` | jeweils `student` |
| `passwordFile` | `extras/compose/postgres/password.txt`; Inhalt wird lokal gelesen |
| `caFile` | `extras/compose/postgres/init/tls/server.crt`; Vertrauensanker fuer den DB-Server |
| `poolMax` | 5 Verbindungen, erlaubt: 1 bis 100 |
| `poolIdleTimeoutMillis` | 30000 ms; unbenutzte Verbindungen freigeben |
| `poolConnectionTimeoutMillis` | 5000 ms; Verbindungsaufbau begrenzen |
| `queryTimeoutMillis` | 5000 ms; clientseitige Wartezeit auf Abfragen begrenzen |

Alle drei Timeouts muessen zwischen 1 und 60000 ms liegen. Pool-Wartezeit bzw.
Verbindungsaufbau und anschliessende Abfrage haben getrennte Zeitgrenzen;
ihre Dauer kann sich addieren. Explizite relative
Dateipfade gelten ab dem Projektverzeichnis. Ohne Pfadangabe werden die
entsprechenden Dateien relativ zum Konfigurationsmodul aufgeloest.
Fehlende Dateien oder eine leere Passwortdatei verhindern den Start.
Die Verbindung verwendet direkte TLS-Aushandlung mit PostgreSQL, ausschliesslich
TLS 1.3 und aktivierter Zertifikats- und Hostnamenpruefung. Das CA-Zertifikat muss
zum laufenden Server passen; es wird kein privater DB-Schluessel benoetigt.
SQL-Abfragen und Parameter werden nicht automatisch geloggt. Fehler unbenutzter
Poolverbindungen werden ohne interne Fehlerdetails protokolliert.

`src/server.mts` startet HTTPS und verwaltet den Shutdown. Bei `Strg+C` (`SIGINT`)
oder `SIGTERM` nimmt der Server keine neuen Verbindungen mehr an, laesst laufende
HTTP-Anfragen und HTTP/2-Sessions auslaufen und schliesst danach den Pool.
Mehrfaches Schliessen verwendet denselben Abschlussvorgang. Auch ein
fehlgeschlagener HTTPS-Start gibt den Pool frei.

Manuell geprueft: TLS 1.3 mit dem DB-User `student`, Wiederverwendung einer
Verbindung, Bestand 5/5/6, Pool-Schliessen, Ablehnung eines fremden CA-Zertifikats
und Fehler bei nicht erreichbarer DB. HTTPS wurde mit HTTP/1.1-Keep-Alive und
HTTP/2 einschliesslich Shutdown und anschliessend geschlossenem Pool geprueft.

### App und Router

`StudentRepository.findById(id)` in `src/student/repository/` laedt einen
Studierenden mit Adresse und allen Pruefungsleistungen in einer parametrisierten
SQL-Abfrage. Zwei LEFT JOINs erhalten Studierende ohne Leistungen oder Adresse.
Die Rueckgabe entspricht dem Typ `Student` unter `src/student/entity/`:
fehlende Adresse als `null`, fehlende Leistungen als leeres Array,
unbekannte ID als `undefined`. DB-Fehler werden weitergegeben.
Pruefungsleistungen sind aufsteigend nach ID geordnet. Die Abfrage verwendet
kein LIMIT auf Join-Zeilen, damit mehrere Leistungen vollstaendig bleiben.
Noten bleiben dezimale Strings, Zeitstempel `Date`-Werte.

`StudentRepository.find(params)` verwendet dieselben Fetch-Joins und verbindet
alle angegebenen Filter mit AND. Ohne Filter liefert die Suche alle Studierenden,
bei fehlenden Treffern ein leeres Array. Studierende und Leistungen sind jeweils
nach ID geordnet. Diese unbeschraenkte Suche wird weiterhin fuer GraphQL verwendet.

`StudentRepository.findPage(params, pageable)` zaehlt die passenden Studierenden
und liest zuerst deren IDs mit `LIMIT`/`OFFSET`, aufsteigend nach ID. Erst danach
laedt der Fetch-Join die vollstaendigen Aggregate dieser Seite. Gesamtzahl und
ID-Auswahl verwenden dieselben Filter und nur den 1:1-Adress-Join; Leistungen
vervielfachen daher weder die Gesamtzahl noch die Anzahl der Seitenplaetze.
Die drei Abfragen laufen in einer lesenden `REPEATABLE READ`-Transaktion, damit
auch bei parallelen Aenderungen Anzahl, IDs und Aggregate denselben Stand sehen.

| Suchparameter | Vergleich |
|---|---|
| `nachname`, `vorname`, `ort` | Teiltext ohne Unterscheidung von Gross-/Kleinschreibung |
| `matrikelnummer` | Exakt, sechs Ziffern |
| `email` | Exakt, einschliesslich Gross-/Kleinschreibung |
| `plz` | Exakt, fuenf Ziffern |

Alle Werte werden als SQL-Parameter gebunden; `%`, `_` und Backslashes gelten
auch bei Teiltextsuche als woertliche Zeichen. Der DI-Container injiziert die
gemeinsame Repository-Instanz in `StudentService`. Dessen `find` validiert mit Zod,
entfernt umgebende Leerzeichen und weist leere Werte sowie unbekannte Parameter
ab. `findById` akzeptiert positive Ganzzahlen im PostgreSQL-Integerbereich.
Suchwerte werden nicht geloggt; DB-Fehler werden weitergegeben.

Manuell gegen PostgreSQL ueber TLS 1.3 geprueft: alle fuenf Teststudierenden mit
null, einer und zwei Leistungen, unbekannte ID, alle sechs Filter, AND-Kombinationen,
woertliche Sonderzeichen und fehlende Treffer. Die Pruefsummen aller drei Tabellen
waren vor und nach der Pruefung identisch. Fehlende Adressen sind durch lokale
Tests mit simulierten Treiberzeilen abgedeckt.

`src/index.mts` liest die Konfiguration, erzeugt einmal den DI-Container und startet
den HTTPS-Server. `src/app.mts` setzt die Router und Middleware zusammen und kann
ohne Serverstart getestet werden. Der Container haelt einen gemeinsamen Pino-Logger
und eine `StudentService`-Instanz sowie den gemeinsamen Drizzle-Client mit Pool
fuer die Anwendung. Abhaengigkeiten
werden explizit an die Router und Services uebergeben.

| Route | Verhalten |
|---|---|
| `GET /` | Bestehendes `{"msg":"Hello World"}` |
| `GET /rest/:id` | 200 mit Studierendem als JSON und `ETag` (Version); unbekannte oder ungueltige ID: 404 |
| `GET /rest/:id` mit `If-None-Match` | Version unveraendert: 304 ohne Body |
| `GET /rest?nachname=…&page=1&size=5` | 200 mit `content` und `page`-Infos; ohne Parameter erste Seite; leere Seite oder ungueltige Suchfilter: 404 |
| `POST /rest` | `admin` oder `student`; 201 mit `Location`-Header (ohne Body); ungueltige Daten oder vergebene Matrikelnummer/Email/Username: 422; kein JSON: 400 |
| `PUT /rest/:id` | `admin` oder `student`; 204 mit neuem `ETag` (ohne Body); fehlendes `If-Match`: 428; ungueltige oder nicht aktuelle Version: 412; unbekannte/ungueltige ID: 404; ungueltige Daten oder Duplikate: 422; kein JSON: 400 |
| `DELETE /rest/:id` | nur `admin`; immer 204 ohne Body, auch fuer unbekannte oder ungueltige IDs (idempotent); ohne Token 401, als `student` 403 |
| `GET /health/liveness` | Status 200 mit `{"status":"up"}` |
| `GET /health/readiness` | `SELECT 1` erfolgreich: 200 mit `{"status":"up"}`; DB-Fehler: 503 mit `{"status":"down"}` |
| `HEAD /`, `HEAD /rest` | Dieselben Statuscodes und Header, ohne Response-Body |
| `HEAD /health/liveness`, `HEAD /health/readiness` | Dieselbe Pruefung und derselbe Status wie GET, ohne Response-Body |
| Unbekannte Route | JSON mit Status 404 |

Suchparameter: `nachname`, `vorname` und `ort` (Teiltext, ohne Gross-/Kleinschreibung)
sowie `matrikelnummer` (6 Ziffern), `email` und `plz` (5 Ziffern, jeweils exakt).

**Paging (#42):** `page` beginnt im Request bei **1**, `page.number` in der Antwort
bei **0**. Ohne Angaben gilt `page=1&size=5`; `size` darf zwischen 1 und 100 liegen.
Fehlende, nicht ganzzahlige oder ausserhalb des Bereichs liegende Angaben fallen
jeweils auf den Standardwert zurueck. Eine nicht sicher als Ganzzahl darstellbare
Seitennummer oder Offset-Berechnung faellt auf die erste Seite zurueck.
Eine gueltige Seite hinter dem letzten Treffer ergibt 404.
Die Listenantwort ist nun ein Objekt statt des bisherigen direkten Arrays:

```json
{
  "content": [{
    "id": 20,
    "version": 0,
    "matrikelnummer": "654321",
    "nachname": "Musterfrau",
    "vorname": "Erika",
    "email": "erika.musterfrau@h-ka.de",
    "username": "erika",
    "erzeugt": "2026-10-02T00:00:00.000Z",
    "aktualisiert": "2026-10-02T00:00:00.000Z",
    "adresse": { "plz": "76131", "ort": "Karlsruhe" },
    "pruefungsleistungen": []
  }],
  "page": { "number": 1, "size": 1, "totalElements": 2, "totalPages": 2 }
}
```

Das Beispiel beschreibt `GET /rest?nachname=muster&page=2&size=1` mit den CSV-Fixtures.
`content` enthaelt vollstaendige `StudentDTO`-Objekte einschliesslich aller Leistungen;
`totalElements` und `totalPages` beziehen sich auf alle Treffer der Filter.
GraphQL liefert weiterhin seine bisherige Liste ohne Paging.

Ein `Accept`-Header ohne JSON (z.B. `text/plain`) liefert 406. Die Antwort ist ein
`StudentDTO` (`src/student/router/student-dto.mts`): Adresse und Pruefungsleistungen
ohne interne IDs, Noten als Zahl. Der `ETag` ist die Version in Anfuehrungszeichen,
z.B. `"0"`. `If-None-Match` wird exakt verglichen.
Bekannte Einschränkung: Bei gzip-komprimierten Antworten macht `hono/compress` daraus
ein schwaches `W/"0"`; sendet ein Client das zurück (z.B. ein Browser), gibt es 200
statt 304. Für Tests mit Bruno und Vitest (`If-None-Match: "0"`) spielt das keine
Rolle. Fuer PUT einen starken ETag aus einem GET mit `Accept-Encoding: identity`
verwenden; ein schwacher ETag wird als `If-Match` mit 412 abgelehnt.
**Loeschen mit DELETE:** Wie im Beispiel der Vorlesung antwortet `DELETE /rest/:id`
immer mit 204, weil DELETE idempotent ist. Das Repository loescht nur die Zeile in
`student`; Adresse und Pruefungsleistungen entfernt PostgreSQL per `ON DELETE CASCADE`.
`Student` bleibt das zentrale Aggregate mit Adresse (1:1) und Pruefungsleistungen (1:N).

**GraphQL** (`src/student/graphql/`, GraphQL Yoga wie im Beispiel der Vorlesung): Ein
Endpunkt `POST /graphql`; der Client waehlt die Felder selbst. Lesen ist wie bei REST
ohne Token moeglich:

```graphql
{
  student(id: "20") { id nachname adresse { ort } pruefungsleistungen { modul note } }
  studenten(input: { nachname: "muster" }) { id vorname }
}
```

Das Schema (`schema.mts`) definiert `Student`, `Adresse`, `Pruefungsleistung` (Note als
`Float`) und `SuchparameterInput` mit denselben Feldern wie die REST-Suche. Die Resolver
(`query-handler.mts`) nutzen `StudentService` und `toStudentDTO`. Auch Fehler kommen
mit Status 200 und stehen unter `errors`: eine unbekannte oder ungueltige ID und keine
Treffer liefern `extensions.code = BAD_USER_INPUT`; andere Fehler maskiert Yoga ohne
interne Details. In Vitest laedt `server.deps.inline` auch Yoga ueber Vitest, weil
`graphql` sonst in zwei Fassungen (Export-Bedingung `development`) mit verschiedenen
`GraphQLError`-Klassen geladen wuerde.

**Mutationen** (`mutation-handler.mts`) mit `Authorization: Bearer <Access-Token>`:
`create(input: StudentInput!) { id }`, `update(id, version, input) { version }` und
`delete(id) { success }`. Sie nutzen den `StudentWriteService` und dieselbe Rollenpruefung
wie REST (`createRoleCheck` in `src/security/roles-required.mts`). `update` uebergibt
die Version wie einen `If-Match`-Header. Fehler: ohne gueltiges Token
`UNAUTHENTICATED`, fehlende Rolle `FORBIDDEN`; ungueltige Daten, Duplikate, unbekannte
ID und veraltete Version `BAD_USER_INPUT` (`src/student/graphql/errors.mts`).
GraphQL ist fuer die Abgabe nicht mehr erforderlich, wurde mit Zustimmung des Profs
aber vollstaendig umgesetzt.

**Neuanlegen mit POST:** Der Request-Body wird mit Zod geprueft
(`src/student/validation/student-validation.mts`, unbekannte Felder werden abgelehnt):

```json
{
  "matrikelnummer": "777777",
  "nachname": "Neu",
  "vorname": "Nora",
  "email": "nora.neu@h-ka.de",
  "username": "nora",
  "adresse": { "plz": "76133", "ort": "Karlsruhe" },
  "pruefungsleistungen": [{ "modul": "Softwareengineering", "note": 1.3, "semester": "WS 2026/27" }]
}
```

Matrikelnummer 6 Ziffern, Namen mit grossem Anfangsbuchstaben (auch Doppelnamen),
gueltige Email, Username 1–20 Zeichen, PLZ 5 Ziffern, Noten nur 1.0 bis 4.0 in den
ueblichen Stufen sowie 5.0, Semester wie `WS 2026/27` oder `SS 2026`; die Liste der
Pruefungsleistungen darf leer sein. Der `StudentWriteService` prueft vorab, ob
Matrikelnummer, Email oder Username schon vergeben sind (`UniqueError`), und legt
Studierenden, Adresse und Leistungen ueber das Repository in einer Transaktion an.
`erzeugt` und `aktualisiert` setzt der Service. POST verlangt ein gueltiges
Keycloak-Access-Token mit der Client-Rolle `admin` oder `student`.

**Aendern mit PUT:** `PUT /rest/:id` erhaelt denselben vollstaendigen JSON-Body
wie POST, ein Bearer-Token fuer `admin` oder `student` und `If-Match` mit dem
zuletzt gelesenen starken ETag, z.B. `"0"`. Bei Erfolg kommt 204 ohne Body mit
dem neuen ETag, z.B. `"1"`. Unbekannte IDs werden nicht neu angelegt.
Authentifizierung und Rollenpruefung laufen zuerst, danach Content-Encoding, Pfad-ID,
Vorhandensein von `If-Match` und JSON geprueft. Die fachliche Validierung und
Versionspruefung uebernimmt der Service. CORS erlaubt PUT und `If-Match`;
der ETag ist fuer Browser freigegeben. OPTIONS benoetigt kein Token.

**Globale Fehlerbehandlung** (`src/error-handler.mts`):
Der Service wirft eigene Fehlerklassen (`src/student/service/errors.mts`), Router
fangen keine Fehler ab. `app.onError` bildet sie zentral ab: `NotFoundError` (unbekannte
oder ungueltige ID, ungueltige Suchparameter, keine Treffer) → 404, `ZodError` und
`UniqueError` → 422, `VersionInvalidError`/`VersionOutdatedError` → 412 und
`VersionRequiredError` → 428, jeweils als Problem Details nach RFC 9457
(`application/problem+json`). 428-Antworten setzen `Cache-Control: no-store`.
Die Security-Fehler liefern wie oben beschrieben 401/403/503; alle anderen
Fehler → 500 ohne interne Details (diese nur im Log). Ungueltiges JSON bei
POST oder PUT beantwortet der Router selbst mit 400.

Die Health-Endpunkte liegen in einem eigenen Router unter `src/admin/` und
durchlaufen dieselbe globale Middleware wie die anderen Routen. Liveness zeigt,
dass die Anwendung Requests unabhaengig von der Datenbank beantworten kann.
Readiness fuehrt bei jedem Aufruf `SELECT 1` ueber denselben Pool wie das Repository
aus. Bei einem Fehler werden keine internen DB-Details ausgegeben oder geloggt;
der naechste Aufruf prueft erneut. Geprueft wird die Datenbankverbindung, nicht
der Zustand des Schemas oder Keycloak. Erreichbare DB, geschlossener Pool und
unabhaengige Liveness wurden manuell geprueft; ebenso Abfrage-Timeout und
anschliessende Wiederverwendbarkeit des Pools.

Globale Middleware setzt Security-Header (u.a. HSTS und `nosniff`), CORS und
Antwortkompression mit `hono/compress`. Die erlaubten Browser-Origins stehen in
`[cors].origins` in `src/config/config.toml`; `GET`, `HEAD`, `POST` und `PUT` sind
freigegeben. Preflights erhalten Status 204. Nicht freigegebene Origins erhalten
keinen `Access-Control-Allow-Origin`-Header; CORS ersetzt keine Authentifizierung.
Die Hono-Optionen heissen `allowHeaders` und `exposeHeaders`.

Antworten werden bei passendem `Accept-Encoding` mit gzip oder deflate komprimiert.
POST und PUT akzeptieren nur unkomprimierte Request-Bodies: ohne
`Content-Encoding` oder mit dem einzelnen Wert `identity` (Gross-/Kleinschreibung
und umgebende Leerzeichen werden ignoriert). Andere Werte wie `gzip`, `br`,
`deflate`, leere Header oder Kodierungslisten werden mit 415 als Problem Details
und `Accept-Encoding: identity` abgelehnt (#41). Die gemeinsame Pruefung erfolgt
nach der Rollenpruefung und vor Body-Lesen, JSON-Parsing und Schreibservice;
bei PUT auch vor der If-Match-Pruefung. Es findet keine Dekompression statt.
CORS erlaubt `Content-Encoding`, damit auch Browser die Antwort erhalten.
Lokale Tests pruefen echte gzip-Bytes, ungelesene Bodies und ausbleibende
Service-Aufrufe. Integrationstests senden echte gzip-Bytes an POST und PUT und
pruefen 415 ohne Datenveraenderung sowie erfolgreiche Requests mit `identity`.
Die Bruno-Collection prueft ebenfalls gzip-Ablehnung und erlaubte identity-Bodies.

`X-Response-Time` misst die Bearbeitungszeit bis zur fertigen Response, ohne die
anschliessende Netzwerkuebertragung. Fehler und Preflights werden ebenfalls
protokolliert. Unerwartete Fehler liefern eine allgemeine JSON-Antwort mit Status
500; fachliche Fehler werden wie im Abschnitt zur globalen Fehlerbehandlung abgebildet.

## Logging

Pino wird ueber `[log]` in `src/config/config.toml` konfiguriert:

| Einstellung | Bedeutung |
|---|---|
| `level` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` oder `silent` |
| `output` | `console`, `file` oder `both` |
| `dir`, `file` | Verzeichnis und Name der JSON-Logdatei; relative Pfade gelten ab dem Arbeitsverzeichnis |
| `pretty` | Lesbare Konsolenausgabe; Dateien bleiben JSON |

Voreingestellt sind `info`, `both`, `log/server.log` und eine lesbare Konsole.
Das Logverzeichnis wird bei Bedarf angelegt und ist in Git ignoriert. Pro Request
werden Methode, Pfad ohne Query und Status auf `info` ausgegeben; die Antwortzeit
wird auf `debug` protokolliert und unabhaengig vom Loglevel als Header geliefert.
Request-Bodies, Query-Werte, Cookies und Authorization-Header werden nicht geloggt.

## Formatierung und Codeanalyse

```powershell
pnpm run fmt          # Formatieren mit Oxfmt (fmt:check prüft nur)
pnpm run lint         # Codeanalyse mit Oxlint (lint:fix korrigiert, was geht)
pnpm run typecheck    # TypeScript-Pruefung ohne Ausgabe von Build-Dateien
pnpm run test:run     # Unit-Tests einmalig; pnpm test fuer den Watch-Modus
```

Vitest hat zwei Projekte (`vitest.config.mts`): **unit** (`src/**/*.test.mts`, ohne
laufende App oder Datenbank) und **integration** (`test/integration/**`, HTTP-Requests
mit `fetch` gegen die laufende App und PostgreSQL):

Fuer Integrationstests die vorhandenen Testzugangsdaten lokal eintragen:

```powershell
Copy-Item test/integration/.env.example test/integration/.env  # nur falls noch nicht vorhanden
```

`CLIENT_SECRET` gehoert zum vorhandenen `student-client`. Die beiden
`TEST_*_PASSWORD`-Werte sind die bestehenden Passwoerter der Benutzer mit
Client-Rolle `admin` beziehungsweise `student`; die Vorlage nennt `admin` und
`erika`. Die `.env` ist ignoriert. Keine neuen Benutzer oder Realm-Importe anlegen.
Die Unit-Tests benoetigen weder diese Datei noch externe Dienste.

Nach Pruefung der Volumes, Ports und Testdaten gemaess den Betriebsanleitungen:

```powershell
docker compose -f extras/compose/backend/compose.yml up -d --wait
pnpm run start  # eigenes Terminal; keine Container-App gleichzeitig auf Port 3000
# In einem zweiten Terminal, ebenfalls im Projektverzeichnis:
pnpm run test:integration
```

Vor und nach den Integrationstests laedt `test/integration/setup.global.mts` die DB per
`QUERY /dev/db_populate` neu (Tabellen neu anlegen, CSV-Testdaten importieren); jeder
Lauf beginnt und endet also mit denselben Daten. Nur in der vorgesehenen
RC1-Testdatenbank ausfuehren: vorhandene Studierendendaten werden ersetzt.
Der Dev-Endpunkt existiert nur mit
`populate = true` in `[db]` von `config.toml` und nutzt fuer `COPY` den Superuser
`postgres` ueber eine kurzlebige eigene Verbindung (`src/config/dev/db-populate.mts`).
Er ist auf die Client-Rolle `admin` beschraenkt. Das globale Setup meldet sich
direkt am OIDC-Token-Endpunkt an, uebergibt die Access-Tokens ueber den
Vitest-Testkontext und meldet die Sitzungen im Teardown ab. Auch bei Fehlern
nach einer erfolgreichen Anmeldung wird deren Logout versucht.
`tls.mts` ergaenzt in Setup und Test-Workern ausschliesslich die konfigurierten
App-/Keycloak-Zertifikate als Vertrauensanker; die Zertifikatspruefung bleibt aktiv.
Die Testdateien laufen parallel; Tests, die Daten anlegen, verwenden deshalb Werte,
die keine Suche der anderen Tests treffen.

Die Tests pruefen App-Komposition, Health-Endpunkte, Middleware, Konfiguration,
Pino-Ausgabe sowie DB-Pool-Konfiguration, Server-Lebenszyklus, Service und Repository.
Die Unit-Tests verwenden keine externen Dienste und keine Datenbank-Fixtures.
JWKS-Transporttests starten kurzlebige lokale HTTPS-Server auf freien Ports.
Die Pino-Tests
starten eigene Node-Prozesse, pruefen deren Ausgabe und entfernen ihre temporaeren
Logverzeichnisse unter `temp`. Pool- und Server-Lebenszyklustests simulieren
externe Ressourcen; sie oeffnen weder einen DB-Zugang noch einen HTTP-Port.
Die Repository-Unit-Tests ersetzen nur den PostgreSQL-Treiber; SQL-Erzeugung und
Ergebnisabbildung laufen mit Drizzle. Sie pruefen Aggregate, Parametrisierung,
LEFT JOINs ohne LIMIT, alle Suchfilter und die Weitergabe von DB-Fehlern.
Service-Tests pruefen Validierung vor dem DB-Zugriff; Health-Tests pruefen
DB-Ausfall und Erholung sowie die unabhaengige Liveness.
Integrationstests decken Health, Suche mit ID (inkl. ETag), Suche mit Suchparametern,
POST und PUT ab. Schreibzugriffe werden mit beiden Client-Rollen geprueft,
einschliesslich 401 bei fehlendem oder ungueltigem Token und 403 fuer DB-Neuladen
mit `student`. PUT-Tests pruefen das Ersetzen von Adresse und Leistungen (auch
eine leere Liste), starke ETags, 400/404/412/422/428 sowie unveraenderte Daten nach
abgelehnten Requests. Zwei parallele PUTs mit derselben Version duerfen genau
einmal schreiben. Encoding-Tests senden echte gzip-Bytes und erwarten 415;
`identity` bleibt erlaubt.

`test/integration/repository/update.test.mts` verwendet zusaetzlich einen eigenen
TLS-DB-Pool gegen dieselbe RC1-Testdatenbank. Zwei parallele Repository-Updates
pruefen den atomaren Versionsvergleich ohne Service-Vorpruefung. Eine absichtlich
ungueltige Note verletzt den DB-Constraint nach dem Root-/Adress-Update und dem
Loeschen der alten Leistungen: Danach muss das gesamte Aggregate einschliesslich
IDs, Version und Zeitstempeln unveraendert sein. Ein anschliessendes gueltiges
Update prueft die weitere Verwendbarkeit des Pools und die Persistenzregeln.
Die neuen Tests legen eigene Aggregate mit Matrikelnummern in den Bereichen
66xxxx, 67xxxx und 68xxxx an; die gemeinsam gelesenen CSV-Fixtures bleiben bis
zum globalen Teardown unangetastet. Lasttests folgen.

Die Regeln für Oxlint stehen in `oxlint.config.mts`; alle Kategorien sind als
Fehler eingestellt, inklusive Typprüfung.

**SonarQube** läuft als Docker-Container (Daten unter `C:\Zimmermann\volumes\sonarqube`,
Scanner unter `C:\Zimmermann\sonar-scanner`):

```powershell
cd extras\compose\sonarqube
docker compose up       # Server unter http://localhost:9000
```

Beim ersten Start mit `admin`/`admin` einloggen und das Passwort ändern. Unter
*My Account > Security* einen *Global Analysis Token* erzeugen und als
Umgebungsvariable speichern (der Token gehört nicht ins Repo):

```powershell
[Environment]::SetEnvironmentVariable("SONAR_TOKEN", "<Token>", "User")
pnpm run sonar            # in einer zweiten PowerShell, nach Neustart von Terminal bzw. VS Code
```

Das Ergebnis steht danach unter <http://localhost:9000>. Beenden mit `docker compose down`.

Paging ist lokal mit 452 Unit-Tests (einschliesslich SQL-Erzeugung und
Transaktionssteuerung) sowie 33 lesenden REST-/GraphQL-Integrationstests gegen
PostgreSQL 19rc1 geprueft. Fuer diesen Lauf wurde eine lokale Testkonfiguration
unter `tmp/paging/` ohne globales Datenreset-Setup verwendet. Der Bestand wurde
vorher und nachher gegen die CSV-Fixtures (5/5/6) verglichen; Daten und Sequenzen
blieben unveraendert. Die regulaere Integrationstest-Konfiguration behaelt ihren
beschriebenen Reset-Ablauf.

## Bruno

Die Collection `extras/bruno/student` (Format „OpenCollection“)
enthaelt Requests mit Assertions fuer Health, Suche mit ID (inkl. ETag und
406), Suche mit Suchparametern, Neuanlegen (inkl. 400 und 422), PUT mit
Versionsschutz und die Ablehnung komprimierter Request-Bodies.
Lese- und Health-Requests bleiben ohne Token nutzbar. Die komplette Collection
benoetigt dieselbe lokale Testumgebung wie die Integrationstests: Backend mit
RC1 und Keycloak, lokale App mit `populate = true`. Der App-Container hat keinen
Dev-Endpunkt und eignet sich daher nicht fuer den kompletten Collection-Lauf.

Die ausgefuellte Test-`.env` einmal nach `extras/bruno/student/.env` kopieren
(eine vorhandene Datei erhalten). Bruno liest die Werte als `process.env.*`.
In der App die Collection ueber *Open Collection* oeffnen und das vorhandene
`src/config/tls/certificate.crt` als CA verwenden; TLS-Pruefung aktiviert lassen.
Die Reihenfolge fuer einen vollstaendigen Lauf ist:
**Keycloak → Dev → Health → REST → GraphQL → Security → Abschluss**.
Die beiden Token-Anfragen setzen nur Laufzeitvariablen mit `bru.setVar`.
Die POST-Anfragen unter `Neu anlegen` erben das Admin-Token; die Security-Anfragen pruefen zusaetzlich `student`
sowie fehlende und ungueltige Tokens. Abschluss stellt die CSV-Fixtures wieder
her, meldet beide Sitzungen ab und leert die Token-Variablen. Bei manuellen
Einzelanfragen ebenfalls abschliessend diesen Ordner ausfuehren. Nach einem
abgebrochenen Lauf die DB und noch vorhandene Testanmeldungen entsprechend bereinigen.

Mit der zur Bruno-App passenden CLI `4.3.0` ist der komplette Lauf reproduzierbar:

```powershell
Push-Location extras/bruno/student
pnpm dlx @usebruno/cli@4.3.0 run -r --cacert ../../../src/config/tls/certificate.crt --noproxy --reporter-skip-all-headers --reporter-skip-body
Pop-Location
```

Der Ordner `REST/Suche mit Suchparameter` umfasst einschliesslich Paging
14 lesende Requests mit 59 Assertions. Der gezielte Lauf wurde gegen die
unveraenderten RC1-Fixtures erfolgreich ausgefuehrt. Bruno 4.3.0 meldet beim
Einlesen der Collection Warnungen zu geerbten Auth-Typen; die oeffentlichen
Suchrequests und alle Assertions bestehen.

Keine ausfuehrlichen Reports mit Token-Antworten oder Login-Formularen speichern.
Die Tests „kein JSON“ senden absichtlich rohe Bytes, damit der HTTP-Client daraus
keinen gueltigen JSON-String erzeugt.

`REST/Aendern` ist eine zusammenhaengende Folge von 18 Requests: eigener
Teststudent mit Matrikelnummer 777779, GET mit `Accept-Encoding: identity` fuer
einen starken ETag, PUT mit diesem ETag und anschliessende Kontrolle. URL und
ETag kommen aus den Antworten und liegen ausschliesslich in Laufzeitvariablen.
Admin aendert Adresse und Leistungen, `student` leert spaeter die Leistungsliste.
Die Folge prueft 400/401/404/412/422/428 und gzip-Ablehnung mit 415 bei POST/PUT.
Ein GET nach den Fehlerfaellen vergleicht das vollstaendige Aggregate einschliesslich
Version und Zeitstempeln mit dem zuletzt gespeicherten Stand. Die gzip-Faelle
senden vorbereitete komprimierte Bytes des gueltigen PUT-Bodies als Buffer.
POST und PUT mit `Content-Encoding: identity` bleiben erfolgreich. Abschluss
leert nach dem DB-Reset auch die PUT-Laufzeitvariablen. Fuer Einzelpruefungen
zuerst Anmeldung, Testdatenreset und die vorbereitenden Requests ausfuehren.
`REST/Loeschen` legt einen eigenen Teststudenten 777780 an (URL in `deleteUrl`) und
prueft 403 als `student`, 401 ohne Token, 204 als `admin`, danach 404 beim Lesen
sowie 204 fuer eine unbekannte ID. `GraphQL/Query` liest Studierende per ID und Suche
(ohne Token) und prueft `BAD_USER_INPUT` bei unbekannter ID bzw. ohne Treffer.
`GraphQL/Mutation` legt Teststudent 777781 an (ID in `gqlId`), aendert und loescht ihn
und prueft `UNAUTHENTICATED`, `FORBIDDEN` sowie `BAD_USER_INPUT`.

## Lasttest mit Grafana k6

`test/lasttest/script.ts` (angelehnt an das Beispiel der Vorlesung) erzeugt mit k6 Last
auf die laufende App: GET mit ID, GET mit `If-None-Match` (304), Suche nach Nachname und
PLZ, Suche ohne Treffer (404), POST mit Admin-Token und eine GraphQL-Query. Jedes
Szenario steigert die virtuellen User in 5 s, haelt sie 20 s und faehrt sie in 5 s
herunter (insgesamt bis zu 40 gleichzeitig). `setup()` holt einen Admin-Token direkt bei
Keycloak (Zugangsdaten aus `test/integration/.env`) und laedt die DB per
`/dev/db_populate` neu; `teardown()` stellt die Testdaten wieder her und meldet ab.

```powershell
docker compose -f extras/compose/backend/compose.yml up -d --wait
pnpm run start                         # eigene PowerShell
cd test\lasttest
C:\Zimmermann\k6\k6.exe run script.ts  # Verlauf live unter http://localhost:5665
cd ..\..
# danach App mit Strg+C beenden und das Backend mit docker compose ... down stoppen
```

Die erwarteten 404-Antworten zaehlen bei k6 zu `http_req_failed` (ca. 5 %). Beispiellauf:
1030 Requests in 30 s, Antwortzeit im Mittel 8,5 ms (p95 16 ms). k6 laedt `expect` zur
Laufzeit von `jslib.k6.io` und akzeptiert die selbstsignierten Zertifikate wie im Beispiel
der Vorlesung mit `insecureSkipTLSVerify`.

## Monitoring mit Prometheus und Grafana

Die Middleware `trackMetrics` (`src/monitoring/`) zaehlt jeden Request
(`http_requests_total`) und misst seine Dauer (`http_request_duration_seconds`), jeweils
mit Methode, Routenmuster und Statuscode. Dazu kommen Standardmetriken von Node wie CPU,
Heap und Event-Loop-Verzoegerung. `GET /prometheus` liefert alles im Textformat von
Prometheus. Abweichend vom Beispiel der Vorlesung ist `path` das Routenmuster
(`/rest/:id`, unbekannte Pfade `/*`), damit nicht jede ID eine eigene Zeitreihe erzeugt.

In `extras/compose/prometheus-grafana` fragt Prometheus die App alle 3 s ueber
`https://host.docker.internal:3000/prometheus` ab; Grafana zeigt die Daten an und hat
Prometheus automatisch als Datenquelle. Daten liegen wie im Beispiel der Vorlesung in
Bind Mounts (`prometheus-data/`, `grafana.db`, beide git-ignoriert).

```powershell
# einmalig: leere SQLite-Datei fuer Grafana anlegen
New-Item -ItemType File extras\compose\prometheus-grafana\grafana.db

docker compose -f extras/compose/backend/compose.yml up -d --wait
docker compose -f extras/compose/prometheus-grafana/compose.yml up -d --wait
pnpm run start                         # eigene PowerShell; Last z.B. mit dem k6-Lasttest
# danach: App mit Strg+C beenden, beide Compose-Projekte mit ... down stoppen
```

| Was | Adresse |
|---|---|
| Metriken der App | <https://localhost:3000/prometheus> |
| Prometheus, z.B. Abfrage `http_requests_total` | <http://localhost:9090> |
| Abgefragte Ziele (Status `UP`) | <http://localhost:9090/targets> |
| Grafana (ohne Login, Port 3000 belegt die App) | <http://localhost:3333> |

Dashboard einmalig in Grafana importieren: _Dashboards_ → _New_ → _Import_, ID `11159`
(Node.js Application Dashboard) → _Load_, als Datenquelle _Prometheus_ waehlen →
_Import_. Es bleibt in `grafana.db` gespeichert; rechts oben z.B. _Last 5 minutes_
waehlen. Zum Zuruecksetzen Grafana stoppen und `grafana.db` durch eine leere Datei
ersetzen.

## Dokumentation mit AsciiDoctor und PlantUML

Das Projekthandbuch `extras/doc/projekthandbuch.adoc` ist in AsciiDoc geschrieben und
bindet UML-Diagramme aus `extras/doc/*.plantuml` ein: Use Cases, Komponenten,
Klassendiagramme der Router und Services, ein Sequenzdiagramm fuer `GET /rest/:id` und
das ER-Diagramm. Die HTML-Fassung wird so erzeugt (Ergebnis git-ignoriert):

```powershell
pnpm run asciidoctor   # -> extras/doc/html/projekthandbuch.html
```

`asciidoctor-kroki` laesst die Diagramme vom oeffentlichen Server <https://kroki.io>
rendern; das HTML verlinkt die SVG-Grafiken dort, daher ist zum Erzeugen und Ansehen
eine Internetverbindung noetig. In VS Code zeigt die AsciiDoc-Erweiterung eine Vorschau
mit `Strg+Shift+V` (dafuer in ihren Einstellungen Kroki aktivieren), die
PlantUML-Erweiterung mit `Alt+D`.

## Abhängigkeiten und Sicherheitslücken

```powershell
pnpm outdated              # neuere Versionen der Pakete aus package.json
pnpm audit --prod          # Sicherheitslücken in den dependencies (ohne devDependencies)
pnpm run dependency-check  # OWASP Dependency Check, Ergebnis in dependency-check-report.html
```

OWASP Dependency Check liegt unter `C:\Zimmermann\dependency-check` und gleicht die
Pakete mit der CVE-Datenbank der NIST ab. Dafür braucht man einen eigenen API-Key
(<https://nvd.nist.gov/developers/request-an-api-key>), der als Umgebungsvariable
gespeichert wird und nicht ins Repo gehört:

```powershell
[Environment]::SetEnvironmentVariable("NVD_API_KEY", "<Key>", "User")
```

Bewusst ignorierte Fehlalarme stehen mit Begründung in
`scripts/dependency-check-suppression.xml`.

Als ergaenzendes Sicherheitspaket zum Drizzle-Feature (#19) wird
`minimatch` fuer `eslint@10.14.0` und `@eslint/config-array@0.23.5` gezielt auf
`11.0.1` festgelegt. Die Overrides in `pnpm-workspace.yaml` beheben
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) in der
Entwicklungsabhaengigkeit; die Elternpakete verlangen noch Version 10.
Da dies deren Versionsbereich ueberschreitet, wurden rekursive Dateisuche,
Brace-/Extglob-Muster, partielle Pfadtreffer, Ignore-Muster und die
Regelausfuehrung mit ESLint gesondert geprueft. Alle vier Projektchecks bestehen
mit inzwischen 90 Tests; `pnpm audit` und `pnpm audit --prod` melden keine bekannten Luecken.
Bei einem Update der beiden Elternpakete muessen die Overrides erneut geprueft
und entfernt werden, sobald deren regulaere Abhaengigkeiten den Fix enthalten.

Die Warnung „No lock file exists … run `npm install --package-lock`“ kann ignoriert
werden: Sie kommt vom Node Package Analyzer, der nur `package-lock.json` von npm
liest. Unser `pnpm-lock.yaml` wertet der Pnpm Audit Analyzer aus. Dafür übergibt das
Skript den Pfad zu `pnpm.cmd` aus `PNPM_HOME`, weil Dependency Check pnpm unter
Windows nicht selbst findet.

## Entwicklung mit Git

Jedes Feature wird auf einem eigenen Branch von einem aktuellen `main` entwickelt.
Die kleinen Commit-Pakete desselben Features bleiben auf diesem Branch. Erst nach
vollstaendiger Umsetzung, Commits und erfolgreichen Pruefungen wird nach `main`
gemergt.
Commit-Messages auf Englisch nach [Conventional Commits](https://www.conventionalcommits.org)
(`feat:`, `fix:`, `docs:`, `chore:` …).

**CI mit GitHub Actions** (`.github/workflows/ci.yml`): Bei jedem Push und Pull Request
laufen `pnpm install --frozen-lockfile`, Oxfmt (`fmt:check`), Oxlint, `tsc` und die
Unit-Tests. Die Actions sind per Commit-SHA eingebunden. Integrationstests brauchen App
und PostgreSQL und laufen nur lokal (wie in Aufgabe 1).

## Stand

Die Hono-Anwendungsbasis mit HTTPS, Router-/Service-Trennung, manueller DI,
Pino-Logging, Antwortzeit, CORS, Security-Headern und Antwortkompression ist
implementiert. TOML wird mit c12 eingelesen und mit Zod validiert.
Liveness ist von externen Diensten unabhaengig; Readiness prueft PostgreSQL.
Oxfmt, Oxlint, eine separate Typpruefung, lokale Vitest-Tests und SonarQube-Konfiguration sind
vorhanden. Nach dem separaten minimatch-Sicherheitspaket zu #19 melden
`pnpm audit` und `pnpm audit --prod` keine bekannten Sicherheitsluecken.
OWASP Dependency Check wurde fuer die neuen Dependencies noch nicht erneut
ausgefuehrt; der erforderliche `NVD_API_KEY` ist lokal nicht gesetzt.

Das Studierendenmodell, CSV-Testdaten und wiederholbares Neuladen sind umgesetzt
und gegen PostgreSQL 19rc1 geprueft (#18). Geprueft sind auch Constraints,
Beziehungen, ID-Erzeugung, Loeschkaskaden und Rollback bei einem Importfehler.
Das Drizzle-Schema und seine Beziehungen sind aus der bestehenden Datenbank
abgeleitet und lesend geprueft (#19). DB-Konfiguration, TLS-Pool, manuelle DI,
geordnetes Schliessen, Fetch-Joins, Aggregate-Abbildung, flexible Suche,
Service-Validierung und DB-Readiness sind umgesetzt. Die REST-Schnittstelle bietet
Suche mit ID (inkl. ETag/304) und mit Suchparametern (#20, #21), eine globale
Fehlerbehandlung mit Problem Details (#22) und Neuanlegen per POST mit Zod (#23).
Eine Bruno-Collection prueft diese Endpunkte (#24). Unit-Tests und Integrationstests
mit `fetch` gegen App und PostgreSQL laufen mit Vitest; die DB wird vorher ueber den
Dev-Endpunkt neu geladen (#25). GitHub Actions prueft jeden Push mit Oxfmt, Oxlint,
`tsc` und den Unit-Tests (#26). Das Hardened-App-Image ist umgesetzt (#27);
Docker Compose startet Anwendung, PostgreSQL und den vorhandenen Keycloak
gemeinsam (#28). Keycloak verwendet weiterhin seine bisherige Beta4-Datenbank;
die Studierendenanwendung verwendet die getrennte RC1-Instanz.
Keycloak-Konfiguration und Token-Verifier mit `jose` sind umgesetzt und mit
echten Tokens geprueft. Rollen-Middleware und Endpunktschutz fuer POST und
DB-Neuladen sind implementiert. Echte Admin-/Student-Anmeldungen werden in
Integrationstests und Bruno verwendet; TLS-Vertrauen ist explizit konfiguriert.
Die vorhandene Keycloak-Einrichtung ist damit fuer die Anwendung angebunden
(#29); Token-Pruefung und Rollenfreigaben sind durchgaengig geprueft (#30/#31).

PUT mit Versionsschutz (#32) verwendet die Repository-Methode `update`.
Sie prueft ID und erwartete Version direkt im SQL-UPDATE, erhoeht die Version
und setzt `aktualisiert` in derselben Transaktion wie Adresse und Leistungen.
`erzeugt` bleibt erhalten. Die Adresse wird ueber den eindeutigen
Student-Fremdschluessel aktualisiert oder bei Fehlen angelegt; eine vorhandene
Adress-ID bleibt erhalten. Die Leistungsliste wird vollstaendig ersetzt,
ihre technischen IDs werden neu vergeben. Eine leere Liste entfernt alle
bisherigen Leistungen dieses Studenten.
Ohne passendes ID-/Versionspaar liefert die Methode `undefined` und laesst
die Kinddaten unveraendert. DB-Fehler brechen die gesamte Transaktion ab.
Lokale Tests pruefen das von Drizzle erzeugte SQL und die Transaktionssteuerung
mit ersetztem pg-Treiber. Echte PostgreSQL-Integrationstests pruefen konkurrierende
Updates und Rollback. PUT-Route, Rollenfreigabe, CORS und
HTTP-Fehlerzuordnung sind umgesetzt und lokal mit ersetztem Repository und
Token-Verifier geprueft; HTTP-Integrationstests verwenden echte Keycloak-Tokens
und die RC1-Testdatenbank. Bruno prueft dieselben Schreib-Endpunkte mit echten
Tokens, uebernommenen ETags, Fehlerfaellen und abschliessendem Datenreset.

`StudentWriteService.update` validiert ID, Versionsangabe und vollstaendigen
Body vor dem Datenbankzugriff. Lese- und Schreibservice verwenden dasselbe
`StudentIdSchema` fuer ganze Zahlen von 1 bis 2147483647. Das `StudentUpdateSchema`
verwendet dieselben fachlichen Pflichtfelder wie POST, einschliesslich Adresse
und Leistungsliste; IDs, Version und Zeitstempel im Body werden abgelehnt.
Noten werden fuer Drizzle in dezimale Strings umgewandelt.

`IfMatchSchema` akzeptiert einen einzelnen starken ETag wie `"0"` mit einer
Versionsnummer von 0 bis 2147483647. Fuehrende Nullen, schwache ETags, Listen
und `*` werden nicht unterstuetzt. `VersionInvalidError` kennzeichnet ungueltige
Versionsangaben, `VersionOutdatedError` eine Abweichung vom gespeicherten Stand.
Beide Meldungen enthalten keine uebernommenen Headerwerte. Unbekannte oder
inzwischen geloeschte Studierende ergeben `NotFoundError`.

Matrikelnummer, E-Mail und Username werden ueber `StudentRepository.existsBy`
unter Ausschluss der eigenen ID geprueft; eigene unveraenderte Werte sind
dadurch erlaubt. Diese Vorpruefung ersetzt keine Datenbank-Constraints.
Der atomare Versionsvergleich im Repository entscheidet ueber das Schreiben;
bei einem Konflikt erfolgt keine automatische Wiederholung. Service-Tests
pruefen diese Faelle mit ersetztem Repository, ohne externe Dienste.

DELETE (#33) ist auf die Client-Rolle `admin` beschraenkt und liefert immer 204;
Adresse und Leistungen loescht PostgreSQL per Kaskade. Unit-, Integrations- und
Bruno-Tests pruefen Loeschen, Idempotenz sowie 401/403.

GraphQL-Queries mit GraphQL Yoga (#34) lesen Studierende per ID und Suche unter
`POST /graphql`; Unit-, Integrations- und Bruno-Tests decken Treffer, Felder und
`BAD_USER_INPUT` ab. GraphQL-Mutationen fuer Anlegen, Aendern und Loeschen mit Rollenpruefung
sind umgesetzt (#35); Unit- und Integrationstests pruefen Rollen und Fehlercodes.
Ein Lasttest mit Grafana k6 deckt REST und GraphQL ab (#36). Das Projekthandbuch mit
AsciiDoctor und PlantUML beschreibt Architektur, Schnittstellen und Datenmodell (#37).
Metriken fuer Prometheus unter `/prometheus` und ein Compose-Projekt mit Prometheus und
Grafana ermoeglichen das Monitoring (#43).

## Team

- [@Freud170](https://github.com/Freud170)
- [@JM01332](https://github.com/JM01332)
