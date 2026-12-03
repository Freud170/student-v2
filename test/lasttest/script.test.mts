import { describe, expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import { parse } from 'dotenv';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
type Scenario = {
    phase: 'setup' | 'teardown';
    loginStatus?: number;
    resetStatus?: number;
    logoutStatus?: number;
    resetThrows?: boolean;
    env?: string;
};
type Result = {
    calls: string[];
    logs: string[];
    error?: string;
    tokens?: object;
    credentials?: Record<string, string>[];
};

// Node laedt das unveraenderte k6-Skript; nur k6-Module und open() werden ersetzt.
// Der eigene Prozess verhindert, dass Loader-Hooks andere Unit-Tests beeinflussen.
const runLifecycle = async (scenario: Scenario): Promise<Result> => {
    const script = `
        import { registerHooks } from 'node:module';
        const scenario = JSON.parse(process.argv[2]);
        const calls = [];
        const logs = [];
        const credentials = [];
        globalThis.open = () => scenario.env ?? 'CLIENT_SECRET=fake-secret\\nTEST_ADMIN_PASSWORD=fake-password';
        globalThis.http = {
            TLS_1_3: 'tls1.3',
            post(url, body) {
                const logout = url.endsWith('/logout');
                calls.push(logout ? 'logout:' + body.refresh_token : 'login');
                if (scenario.env !== undefined) credentials.push(body);
                return { status: logout ? scenario.logoutStatus ?? 204 : scenario.loginStatus ?? 200,
                    body: JSON.stringify({ access_token: 'fake-access', refresh_token: 'fake-refresh' }) };
            },
            request(method, url, body, options) {
                calls.push('reset:' + options.headers.Authorization);
                if (scenario.resetThrows) throw new Error('simulated reset transport failure');
                return { status: scenario.resetStatus ?? 200 };
            },
        };
        const modules = {
            'k6/http': 'export default globalThis.http;',
            'k6/options': 'export {};',
            'k6': 'export const sleep = () => {};',
            'https://jslib.k6.io/k6-testing/0.6.1/index.js': 'export const expect = () => {};',
        };
        registerHooks({ resolve(specifier, context, nextResolve) {
            if (Object.hasOwn(modules, specifier)) return {
                url: 'data:text/javascript,' + encodeURIComponent(modules[specifier]), shortCircuit: true,
            };
            return nextResolve(specifier, context);
        }});
        const hooks = await import(process.argv[1]);
        const write = console.log;
        console.log = (message) => logs.push(message);
        const result = { calls, logs };
        if (scenario.env !== undefined) result.credentials = credentials;
        try {
            result.tokens = hooks[scenario.phase]({ accessToken: 'fake-access', refreshToken: 'fake-refresh' });
        } catch (error) { result.error = error.message; }
        write(JSON.stringify(result));
    `;
    const { stdout } = await execFileAsync(process.execPath, [
        '--input-type=module',
        '--eval',
        script,
        new URL('./script.ts', import.meta.url).href,
        JSON.stringify(scenario),
    ]);
    return JSON.parse(stdout) as Result;
};

describe('k6 Setup und Teardown ohne externe Dienste', () => {
    test('Setup behaelt die Sitzung fuer die Lastszenarien', async () => {
        const result = await runLifecycle({ phase: 'setup' });
        expect(result).toStrictEqual({
            calls: ['login', 'reset:Bearer fake-access'],
            logs: ['DB neu geladen'],
            tokens: { accessToken: 'fake-access', refreshToken: 'fake-refresh' },
        });
    });

    test('fehlgeschlagener Login startet weder Reset noch Logout', async () => {
        const result = await runLifecycle({ phase: 'setup', loginStatus: 401 });
        expect(result).toStrictEqual({
            calls: ['login'],
            logs: [],
            error: 'Token fuer admin: status=401',
        });
    });

    test('Teardown bestaetigt Erfolg erst nach Reset und Logout', async () => {
        const result = await runLifecycle({ phase: 'teardown' });
        expect(result).toStrictEqual({
            calls: ['reset:Bearer fake-access', 'logout:fake-refresh'],
            logs: ['DB neu geladen, admin abgemeldet'],
        });
    });
});

describe.each(['setup', 'teardown'] as const)('k6 %s bei Resetfehlern', (phase) => {
    test.each([
        { resetStatus: 503, error: 'db_populate: status=503' },
        { resetThrows: true, error: 'simulated reset transport failure' },
    ])('versucht Logout und behaelt den Resetfehler: $error', async ({ error, ...failure }) => {
        const result = await runLifecycle({ phase, ...failure });
        expect(result.calls).toContain('reset:Bearer fake-access');
        expect(result.calls.at(-1)).toBe('logout:fake-refresh');
        expect(result.error).toBe(error);
        expect(result.logs).toStrictEqual([]);
    });

    test('meldet einen ebenfalls fehlgeschlagenen Logout', async () => {
        const result = await runLifecycle({ phase, resetStatus: 503, logoutStatus: 500 });
        expect(result.calls.at(-1)).toBe('logout:fake-refresh');
        expect(result.error).toBe('Keycloak-Logout: status=500');
        expect(result.logs).toStrictEqual([]);
    });
});

describe('k6 Logoutfehler', () => {
    // oxlint-disable-next-line no-magic-numbers
    test.each([0, 400, 500])(
        'Status %i darf keinen erfolgreichen Teardown melden',
        async (logoutStatus) => {
            const result = await runLifecycle({ phase: 'teardown', logoutStatus });
            expect(result.error).toBe(`Keycloak-Logout: status=${logoutStatus}`);
            expect(result.logs).toStrictEqual([]);
        },
    );
});

describe.each(['setup', 'teardown'] as const)('k6 %s liest dieselbe .env wie dotenv', (phase) => {
    test.each([
        ['ohne Anfuehrungszeichen', 'fake=value'],
        ['doppelte Anfuehrungszeichen', '"fake # value"'],
        ['einfache Anfuehrungszeichen', "'fake # value'"],
        ['Backticks', '`fake # value`'],
        ['Leerzeichen im Wert', '"  fake value  "'],
        ['Kommentar nach Wert', 'fake-value # comment'],
        ['Kommentar nach Anfuehrungszeichen', '"fake-value" # comment'],
        ['Escapes in doppelten Anfuehrungszeichen', '"fake\\nvalue\\rnext"'],
        ['literale Escapes in einfachen Anfuehrungszeichen', "'fake\\nvalue'"],
        ['mehrzeiliger Wert', '"fake\nvalue"'],
        ['leerer Wert', ''],
    ])('%s', async (_name, value) => {
        const env = `CLIENT_SECRET=${value}\nTEST_ADMIN_USERNAME=${value}\nTEST_ADMIN_PASSWORD=${value}\n`;
        const expected = parse(env);
        const result = await runLifecycle({ phase, env });
        expect(result.error).toBeUndefined();
        expect(result.credentials).toHaveLength(1);
        expect(result.credentials?.[0]).toMatchObject({
            client_secret: expected['CLIENT_SECRET'],
            ...(phase === 'setup'
                ? {
                      username: expected['TEST_ADMIN_USERNAME'],
                      password: expected['TEST_ADMIN_PASSWORD'],
                  }
                : {}),
        });
    });

    test('BOM, CRLF, export, Leerzeichen und doppelte Schluessel', async () => {
        const env =
            '\uFEFF# comment\r\nCLIENT_SECRET=old\r\n export CLIENT_SECRET = "fake-secret"\r\n TEST_ADMIN_USERNAME = \'admin\'\r\nTEST_ADMIN_PASSWORD = "fake-password"\r\n';
        const expected = parse(env);
        const result = await runLifecycle({ phase, env });
        expect(result.error).toBeUndefined();
        expect(result.credentials?.[0]).toMatchObject({
            client_secret: expected['CLIENT_SECRET'],
            ...(phase === 'setup'
                ? {
                      username: expected['TEST_ADMIN_USERNAME'],
                      password: expected['TEST_ADMIN_PASSWORD'],
                  }
                : {}),
        });
    });
});
