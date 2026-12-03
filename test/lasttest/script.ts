// Lasttest mit Grafana k6 fuer REST und GraphQL.
// Aufruf (App und Backend laufen): k6 run script.ts  im Verzeichnis test/lasttest
// k6 entfernt die TypeScript-Typen selbst ("type stripping"), prueft sie aber nicht.
// oxlint-disable max-lines
// oxlint-disable func-style
// oxlint-disable no-magic-numbers

import http, { type RefinedResponse } from 'k6/http';
import { type Options } from 'k6/options';
// @ts-expect-error k6-Bibliothek fuer expect wird zur Laufzeit von jslib.k6.io geladen
import { expect } from 'https://jslib.k6.io/k6-testing/0.6.1/index.js';
import { sleep } from 'k6';

const baseUrl = 'https://localhost:3000';
const restUrl = `${baseUrl}/rest`;
const graphqlUrl = `${baseUrl}/graphql`;
const dbPopulateUrl = `${baseUrl}/dev/db_populate`;
const oidcUrl = 'https://localhost:8843/realms/student/protocol/openid-connect';
const clientId = 'student-client';

// Testdaten aus den CSV-Dateien
const ids = [1, 20, 30, 40, 50];
const nachnamen = ['muster', 'mann', 'er', 'schmidt', 'becker', 'wagner'];
const nachnamenNichtVorhanden = ['qqq', 'xxx', 'yyy', 'zzz'];

// CLIENT_SECRET und Passwort aus der vorhandenen, git-ignorierten Test-.env lesen;
// open() ist nur im "init"-Kontext von k6 erlaubt, d.h. ausserhalb der Funktionen
// dotenv-Syntax ohne Node-Module: Kommentare, export und mehrzeilige zitierte Werte.
const envAssignment =
    /^\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?$/gmu;
const env = Object.fromEntries(
    [...open('../integration/.env').replace(/\r\n?/gu, '\n').matchAll(envAssignment)].map(
        (match) => {
            const raw = (match[2] ?? '').trim();
            const value = raw.replace(/^(['"`])([\s\S]*)\1$/u, '$2');
            return [
                match[1],
                raw.startsWith('"') ? value.replace(/\\n/gu, '\n').replace(/\\r/gu, '\r') : value,
            ];
        },
    ),
) as Record<string, string | undefined>;

type SetupData = { accessToken: string; refreshToken: string };

const oidc = (operation: string, body: Record<string, string>) =>
    http.post(`${oidcUrl}/${operation}`, {
        client_id: clientId,
        client_secret: env['CLIENT_SECRET'] ?? '',
        ...body,
    });

const dbPopulate = (accessToken: string) => {
    const response = http.request('QUERY', dbPopulateUrl, null, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status !== 200) {
        throw new Error(`db_populate: status=${response.status}`);
    }
};

const logout = (refreshToken: string) => {
    const response = oidc('logout', { refresh_token: refreshToken });
    if (response.status !== 204) {
        throw new Error(`Keycloak-Logout: status=${response.status}`);
    }
};

// https://grafana.com/docs/k6/latest/using-k6/test-lifecycle
// Einmal vor allen Szenarien: Admin-Token holen und die DB neu laden
export function setup(): SetupData {
    const response = oidc('token', {
        grant_type: 'password',
        username: env['TEST_ADMIN_USERNAME'] ?? 'admin',
        password: env['TEST_ADMIN_PASSWORD'] ?? '',
    }) as RefinedResponse<'text'>;
    if (response.status !== 200) {
        throw new Error(`Token fuer admin: status=${response.status}`);
    }
    const { access_token: accessToken, refresh_token: refreshToken } = JSON.parse(
        response.body,
    ) as { access_token: string; refresh_token: string };
    try {
        dbPopulate(accessToken);
    } catch (err) {
        // Nach einem Setup-Fehler wird teardown nicht aufgerufen.
        logout(refreshToken);
        throw err;
    }
    console.log('DB neu geladen');
    return { accessToken, refreshToken };
}

// Einmal nach allen Szenarien: Testdaten wiederherstellen und die Sitzung abmelden
export function teardown({ accessToken, refreshToken }: SetupData) {
    try {
        dbPopulate(accessToken);
    } finally {
        logout(refreshToken);
    }
    console.log('DB neu geladen, admin abgemeldet');
}

const rampUpDuration = '5s';
const steadyDuration = '20s';
const rampDownDuration = '5s';
const stages = (vus: number) => [
    { target: vus, duration: rampUpDuration }, // schrittweise von 0 auf vus virtuelle User
    { target: vus, duration: steadyDuration }, // konstante Last
    { target: 0, duration: rampDownDuration }, // schrittweise wieder auf 0
];

export const options: Options = {
    scenarios: {
        get_id: { exec: 'getById', executor: 'ramping-vus', stages: stages(5) },
        get_id_not_modified: {
            exec: 'getByIdNotModified',
            executor: 'ramping-vus',
            stages: stages(5),
        },
        get_nachname: { exec: 'getByNachname', executor: 'ramping-vus', stages: stages(15) },
        get_plz: { exec: 'getByPlz', executor: 'ramping-vus', stages: stages(5) },
        post_student: { exec: 'postStudent', executor: 'ramping-vus', stages: stages(3) },
        query_student: { exec: 'queryStudent', executor: 'ramping-vus', stages: stages(5) },
        // 404 zaehlt bei k6 zu http_req_failed, obwohl er hier erwartet ist
        get_nachname_nicht_vorhanden: {
            exec: 'getByNachnameNichtVorhanden',
            executor: 'ramping-vus',
            stages: stages(2),
        },
    },
    // Selbstsignierte Zertifikate von App und Keycloak nur im Lasttest akzeptieren.
    insecureSkipTLSVerify: true,
    tlsVersion: http.TLS_1_3,
};

const zufall = <T>(werte: readonly T[]): T => werte[Math.floor(Math.random() * werte.length)] as T;

// GET /rest/<id>
export function getById() {
    const response = http.get(`${restUrl}/${zufall(ids)}`);
    expect(response.status).toBe(200);
    expect(response.headers['Content-Type']).toContain('application/json');
    sleep(1); // Denkzeit eines Benutzers simulieren
}

// GET /rest/<id> mit If-None-Match: unveraenderte Version liefert 304
export function getByIdNotModified() {
    const response = http.get(`${restUrl}/${zufall(ids)}`, {
        headers: { 'If-None-Match': '"0"', 'Accept-Encoding': 'identity' },
    });
    expect(response.status).toBe(304);
    sleep(1);
}

// GET /rest?nachname=<teil>
export function getByNachname() {
    const response = http.get(`${restUrl}?nachname=${zufall(nachnamen)}`);
    expect(response.status).toBe(200);
    expect(response.headers['Content-Type']).toContain('application/json');
    sleep(1);
}

// GET /rest?plz=<plz>
export function getByPlz() {
    const response = http.get(`${restUrl}?plz=76133`);
    expect(response.status).toBe(200);
    sleep(1);
}

// GET /rest?nachname=<nicht vorhanden> liefert 404
export function getByNachnameNichtVorhanden() {
    const response = http.get(`${restUrl}?nachname=${zufall(nachnamenNichtVorhanden)}`);
    expect(response.status).toBe(404);
    sleep(1);
}

// POST /rest mit eindeutiger 6-stelliger Matrikelnummer 8xxxxx: __VU ist die Nummer des
// virtuellen Users ueber alle Szenarien (< 100), __ITER seine Iteration (< 1000)
export function postStudent({ accessToken }: SetupData) {
    const nummer = String(800_000 + (__VU % 100) * 1000 + (__ITER % 1000));
    const student = {
        matrikelnummer: nummer,
        nachname: 'Last',
        vorname: 'Kai',
        email: `last.${nummer}@h-ka.de`,
        username: `last${nummer}`,
        adresse: { plz: '53111', ort: 'Bonn' },
        pruefungsleistungen: [{ modul: 'Datenbanken', note: 2, semester: 'SS 2026' }],
    };
    const response = http.post(restUrl, JSON.stringify(student), {
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    });
    expect(response.status).toBe(201);
    expect(response.headers['Location']).toContain(restUrl);
    sleep(1);
}

// POST /graphql mit Query "student"
export function queryStudent() {
    const body = { query: `{ student(id: "${zufall(ids)}") { id nachname adresse { ort } } }` };
    const response = http.post(graphqlUrl, JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
    });
    expect(response.status).toBe(200);
    expect(response.body).toContain('"nachname"');
    sleep(1);
}
