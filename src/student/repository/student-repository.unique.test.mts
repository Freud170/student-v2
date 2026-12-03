import { DatabaseError, type Pool, type QueryConfig } from 'pg';
import { type StudentCreate, StudentRepository } from './student-repository.mts';
import { describe, expect, test, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import { UniqueError } from '../service/errors.mts';
import { drizzle } from 'drizzle-orm/node-postgres';

const daten: StudentCreate = {
    student: {
        matrikelnummer: '111111',
        nachname: 'Test',
        vorname: 'Theo',
        email: 'theo.test@h-ka.de',
        username: 'theo',
        erzeugt: new Date('2026-12-03T00:00:00Z'),
        aktualisiert: new Date('2026-12-03T00:00:00Z'),
    },
    adresse: { plz: '76133', ort: 'Karlsruhe' },
    pruefungsleistungen: [],
};

const databaseError = (constraint = 'student_email_key') =>
    Object.assign(new DatabaseError('Interne DB-Details', 0, 'error'), {
        code: '23505',
        schema: 'student',
        table: 'student',
        constraint,
        detail: 'Interne DB-Details',
    });

// Drizzle und Repository bleiben echt; der Treiber meldet den Konflikt beim Schreiben.
const setup = (cause: Error, failureAt = 'write') => {
    const statements: string[] = [];
    const query = vi.fn<(command: QueryConfig | string) => Promise<{ rows: number[][] }>>(
        (command) => {
            const text = typeof command === 'string' ? command : command.text;
            statements.push(text);
            if (
                (failureAt === 'write' && /^(?:insert|update) /u.test(text)) ||
                text === failureAt
            ) {
                return Promise.reject(cause);
            }
            return Promise.resolve({ rows: [[1]] });
        },
    );
    const repository = new StudentRepository(drizzle({ client: { query } as unknown as Pool }));
    const write = (operation: 'create' | 'update') =>
        operation === 'create' ? repository.create(daten) : repository.update(1, 0, daten);
    return { write, statements };
};

describe.each(['create', 'update'] as const)(
    'StudentRepository.%s: bekannte Duplikate',
    (operation) => {
        test.each([
            { constraint: 'student_email_key', spalte: 'email' },
            { constraint: 'student_matrikelnummer_key', spalte: 'matrikelnummer' },
            { constraint: 'student_username_key', spalte: 'username' },
        ] as const)(
            '$constraint wird nach ROLLBACK zum UniqueError',
            async ({ constraint, spalte }) => {
                const { write, statements } = setup(databaseError(constraint));
                const error = await write(operation).catch((err: unknown) => err);

                expect(error).toBeInstanceOf(UniqueError);
                expect(error).toMatchObject({
                    spalte,
                    message: new UniqueError(spalte, daten.student[spalte]).message,
                });
                expect(error).not.toHaveProperty('cause');
                expect(error).not.toHaveProperty('query');
                expect(error).not.toHaveProperty('params');
                expect(String(error)).not.toContain('Interne DB-Details');
                expect(statements.at(-1)).toBe('rollback');
                expect(statements).not.toContain('commit');
                expect(statements.join('\n')).not.toContain('"adresse"');
            },
        );
    },
);

describe.each(['create', 'update'] as const)('StudentRepository.%s: andere Fehler', (operation) => {
    test.each([
        { name: 'anderer Constraint', error: databaseError('student_pkey') },
        { name: 'andere Tabelle', error: Object.assign(databaseError(), { table: 'adresse' }) },
        { name: 'anderes Schema', error: Object.assign(databaseError(), { schema: 'public' }) },
        { name: 'CHECK-Verletzung', error: Object.assign(databaseError(), { code: '23514' }) },
        { name: 'fehlende Metadaten', error: new DatabaseError('DB-Fehler', 0, 'error') },
        {
            name: 'kein PostgreSQL-Fehler',
            error: Object.assign(new Error('DB-Fehler'), {
                code: '23505',
                constraint: 'student_email_key',
                schema: 'student',
                table: 'student',
            }),
        },
    ])('$name bleibt unveraendert im Drizzle-Fehler', async ({ error: cause }) => {
        const { write, statements } = setup(cause);
        const error = await write(operation).catch((err: unknown) => err);

        expect(error).toBeInstanceOf(DrizzleQueryError);
        expect(error).toHaveProperty('cause', cause);
        expect(statements.at(-1)).toBe('rollback');
    });
});

describe('Fehler in der Transaktionssteuerung', () => {
    test('PostgreSQL-Konflikt beim COMMIT wird ebenfalls abgebildet', async () => {
        const { write, statements } = setup(databaseError(), 'commit');
        await expect(write('create')).rejects.toBeInstanceOf(UniqueError);
        expect(statements.at(-1)).toBe('rollback');
    });

    test('unbekannter Fehler beim BEGIN bleibt als cause erhalten', async () => {
        const cause = new Error('Verbindung verloren');
        const { write } = setup(cause, 'begin');
        await expect(write('create')).rejects.toMatchObject({ cause });
    });
});
