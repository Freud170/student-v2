import { describe, expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
type Scenario = {
    phase: 'setup' | 'teardown';
    loginStatus?: number;
    resetStatus?: number;
    logoutStatus?: number;
    resetThrows?: boolean;
};
type Result = { calls: string[]; logs: string[]; error?: string; tokens?: object };

// Node laedt das unveraenderte k6-Skript; nur k6-Module und open() werden ersetzt.
// Der eigene Prozess verhindert, dass Loader-Hooks andere Unit-Tests beeinflussen.
const runLifecycle = async (scenario: Scenario): Promise<Result> => {
    const script = `
        import { registerHooks } from 'node:module';
        const scenario = JSON.parse(process.argv[2]);
        const calls = [];
        const logs = [];
        globalThis.open = () => 'CLIENT_SECRET=fake-secret\\nTEST_ADMIN_PASSWORD=fake-password';
        globalThis.http = {
            TLS_1_3: 'tls1.3',
            post(url, body) {
                const logout = url.endsWith('/logout');
                calls.push(logout ? 'logout:' + body.refresh_token : 'login');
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
