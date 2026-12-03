import { Pool, type PoolClient, type QueryConfig } from 'pg';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { DbConfigSchema } from '../db-config.mts';
import { EventEmitter } from 'node:events';
import { createDbPopulate } from './db-populate.mts';
import { createPool } from '../db.mts';
import { pino } from 'pino';
import { readFile } from 'node:fs/promises';

vi.mock(import('../db.mts'), async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, createPool: vi.fn<typeof original.createPool>() };
});
vi.mock(import('node:fs/promises'), async (importOriginal) => {
    const original = await importOriginal();
    return {
        ...original,
        readFile: vi.fn<typeof readFile>(original.readFile) as typeof original.readFile,
    };
});

const config = DbConfigSchema.parse({});
const STATEMENT_COUNT = 4;

// Echter Drizzle-Client und echte SQL-Dateien, nur der pg-Zugriff ist ersetzt.
// Ob PostgreSQL Daten und Sequenzen zurueckrollt, prueft ein gesonderter DB-Lauf.
const setup = (failure?: string) => {
    const statements: string[] = [];
    const query = vi.fn<(command: QueryConfig | string) => Promise<{ rows: unknown[] }>>(
        (command) => {
            const text = typeof command === 'string' ? command : command.text;
            statements.push(text);
            if (failure !== undefined && text.includes(failure)) {
                throw new Error('Datenbankfehler');
            }
            return Promise.resolve({ rows: [] });
        },
    );
    const release = vi.fn<() => void>();
    const pool = new Pool();
    const client = Object.assign(new EventEmitter(), { query, release }) as unknown as PoolClient;
    const connect = vi.fn<() => Promise<PoolClient>>().mockResolvedValue(client);
    vi.spyOn(pool, 'connect').mockImplementation(connect as Pool['connect']);
    const end = vi.spyOn(pool, 'end').mockResolvedValue(undefined);
    vi.mocked(createPool).mockResolvedValue(pool);
    const logger = pino({ level: 'silent' });
    const warn = vi.spyOn(logger, 'warn');
    return { populate: createDbPopulate(config, logger), statements, release, connect, end, warn };
};

const resetMocks = () => {
    vi.mocked(createPool).mockReset();
    vi.mocked(readFile).mockReset();
};

describe('Atomarer Dev-Datenreset', () => {
    beforeEach(resetMocks);

    test('TRUNCATE und alle COPYs nutzen dieselbe Verbindung bis zum COMMIT', async () => {
        const { populate, statements, connect, release, end, warn } = setup();
        await populate();

        expect(createPool).toHaveBeenCalledExactlyOnceWith(
            config,
            config.admin,
            config.adminPasswordFile,
        );
        expect(connect).toHaveBeenCalledOnce();
        expect(statements).toHaveLength(STATEMENT_COUNT);
        expect(statements[0]).toBe('begin');
        expect(statements[1]).toContain(
            'TRUNCATE TABLE student.pruefungsleistung, student.adresse, student.student',
        );
        expect(statements[1]).toContain('RESTART IDENTITY');
        expect(statements[1]).not.toContain('CASCADE');
        expect(statements[2]).toMatch(
            /COPY student[\s\S]*COPY adresse[\s\S]*COPY pruefungsleistung/u,
        );
        expect(statements[3]).toBe('commit');
        expect(statements.join('\n')).not.toMatch(/DROP TABLE|CREATE TABLE/u);
        expect(release).toHaveBeenCalledOnce();
        expect(end).toHaveBeenCalledOnce();
        expect(warn).toHaveBeenLastCalledWith('Die DB wurde neu geladen');
    });

    test.each(['TRUNCATE TABLE', 'COPY student', 'commit'])(
        'Fehler bei %s: ROLLBACK, Verbindung freigeben, Pool schliessen',
        async (failure) => {
            const { populate, statements, release, end, warn } = setup(failure);
            await expect(populate()).rejects.toThrow(/Datenbankfehler|Failed query/u);

            expect(statements.at(-1)).toBe('rollback');
            expect(release).toHaveBeenCalledOnce();
            expect(end).toHaveBeenCalledOnce();
            expect(warn).not.toHaveBeenCalledWith('Die DB wurde neu geladen');
        },
    );
});

describe('Fehler vor dem Datenreset', () => {
    beforeEach(resetMocks);

    test('fehlende SQL-Datei: kein Pool, kein SQL', async () => {
        const { populate, statements } = setup();
        vi.mocked(readFile).mockRejectedValueOnce(new Error('SQL-Datei fehlt'));
        await expect(populate()).rejects.toThrow('SQL-Datei fehlt');
        expect(createPool).not.toHaveBeenCalled();
        expect(statements).toStrictEqual([]);
    });

    test('fehlende Admin-Zugangsdaten: kein SQL', async () => {
        const { populate, statements } = setup();
        vi.mocked(createPool).mockRejectedValueOnce(new Error('Passwortdatei fehlt'));
        await expect(populate()).rejects.toThrow('Passwortdatei fehlt');
        expect(statements).toStrictEqual([]);
    });

    test('Verbindungsfehler: kein SQL, Pool wird trotzdem geschlossen', async () => {
        const { populate, statements, connect, release, end } = setup();
        connect.mockRejectedValueOnce(new Error('Verbindung fehlgeschlagen'));
        await expect(populate()).rejects.toThrow('Verbindung fehlgeschlagen');
        expect(statements).toStrictEqual([]);
        expect(release).not.toHaveBeenCalled();
        expect(end).toHaveBeenCalledOnce();
    });
});
