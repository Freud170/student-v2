import { describe, expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const testKey = 'scanner-test-key';
type ScannerError = { code?: number | string | null; signal?: string };

// Die echten Wrapper laufen in eigenen Node-Prozessen. Nur der Scanner-Aufruf
// wird ersetzt, damit Exitcodes ohne installierte Scanner und Dienste pruefbar sind.
const runScanner = async (name: string, error: ScannerError | null, nvdApiKey = testKey) => {
    const script = `
        import childProcess from 'node:child_process';
        import { syncBuiltinESMExports } from 'node:module';
        const fixture = JSON.parse(process.argv[2]);
        childProcess.exec = (_command, callback) => {
            console.log('scanner-stub-called');
            const error = fixture === null ? null : Object.assign(
                new Error('simulated scanner failure: ' + process.env.NVD_API_KEY), fixture,
            );
            queueMicrotask(() => callback(error, 'scanner output',
                'scanner diagnostic: ' + process.env.NVD_API_KEY));
        };
        syncBuiltinESMExports();
        await import(process.argv[1]);
    `;
    return await execFileAsync(
        process.execPath,
        [
            '--input-type=module',
            '--eval',
            script,
            new URL(`./${name}.mts`, import.meta.url).href,
            JSON.stringify(error),
        ],
        { env: { ...process.env, NVD_API_KEY: nvdApiKey, SONAR_TOKEN: '' } },
    );
};

describe.each(['sonar-scanner', 'dependency-check'])('%s Exitcodes', (name) => {
    test('erfolgreicher Scanner beendet den Wrapper mit 0', async () => {
        const { stdout } = await runScanner(name, null);
        expect(stdout).toContain('scanner-stub-called');
        expect(stdout).toContain('scanner output');
    });

    test.each([
        { label: 'Scanner-Fehler', error: { code: 7 }, expected: 7 },
        { label: 'Startfehler', error: { code: 'ENOENT' }, expected: 1 },
        { label: 'Signalabbruch', error: { code: null, signal: 'SIGTERM' }, expected: 1 },
        { label: 'Fehler ohne Code', error: {}, expected: 1 },
    ])('$label liefert einen Fehlercode', async ({ error, expected }) => {
        await expect(runScanner(name, error)).rejects.toMatchObject({
            code: expected,
            stdout: expect.stringContaining('scanner-stub-called'),
        });
    });
});

describe('Dependency Check NVD-Key', () => {
    test('fehlender Key beendet den Wrapper vor dem Scanner-Aufruf mit 1', async () => {
        await expect(runScanner('dependency-check', null, '')).rejects.toMatchObject({
            code: 1,
            stdout: '',
            stderr: expect.stringContaining('Die Umgebungsvariable NVD_API_KEY ist nicht gesetzt.'),
        });
    });

    test('Scanner-Fehler gibt den Key weder im Aufruf noch in der Diagnose aus', async () => {
        await expect(runScanner('dependency-check', { code: 7 })).rejects.toMatchObject({
            code: 7,
            stdout: expect.not.stringContaining(testKey),
            stderr: expect.not.stringContaining(testKey),
        });
    });
});
