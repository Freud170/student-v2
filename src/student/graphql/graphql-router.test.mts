import { describe, expect, test, vi } from 'vitest';
import { NotFoundError } from '../service/errors.mts';
import { type RoleCheck } from '../../security/roles-required.mts';
import { type Student } from '../entity/student.mts';
import { type StudentService } from '../service/student-service.mts';
import { type StudentWriteService } from '../service/student-write-service.mts';
import { createGraphqlRouter } from './graphql-router.mts';

const student: Student = {
    id: 1,
    version: 0,
    matrikelnummer: '123456',
    nachname: 'Mustermann',
    vorname: 'Max',
    email: 'max.mustermann@h-ka.de',
    username: 'admin',
    erzeugt: new Date('2026-10-01T00:00:00Z'),
    aktualisiert: new Date('2026-10-01T00:00:00Z'),
    adresse: { id: 1, plz: '76133', ort: 'Karlsruhe', studentId: 1 },
    pruefungsleistungen: [
        { id: 1, modul: 'Softwareengineering', note: '1.3', semester: 'WS 2026/27', studentId: 1 },
    ],
};

type GraphQLResponse = {
    data?: Record<string, unknown> | null;
    errors?: { message: string; extensions?: { code?: string } }[];
};

// Router ohne App und ohne Datenbank, mit Service-Mock
const setup = () => {
    const service = {
        findById: vi.fn<StudentService['findById']>().mockResolvedValue(student),
        find: vi.fn<StudentService['find']>().mockResolvedValue([student]),
    };
    const writeService = {
        create: vi.fn<StudentWriteService['create']>(),
        delete: vi.fn<StudentWriteService['delete']>(),
        update: vi.fn<StudentWriteService['update']>(),
    };
    const router = createGraphqlRouter(service, writeService, vi.fn<RoleCheck>());
    const query = async (text: string) => {
        const response = await router.request('/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: text }),
        });
        return { status: response.status, body: (await response.json()) as GraphQLResponse };
    };
    return { service, query };
};

describe('GraphQL-Query student', () => {
    test('liefert genau die abgefragten Felder', async () => {
        const { service, query } = setup();
        const { status, body } = await query(
            '{ student(id: "1") { id nachname adresse { ort } pruefungsleistungen { note } } }',
        );

        expect(status).toBe(200);
        expect(service.findById).toHaveBeenCalledExactlyOnceWith(1);
        expect(body).toStrictEqual({
            data: {
                student: {
                    id: '1',
                    nachname: 'Mustermann',
                    adresse: { ort: 'Karlsruhe' },
                    pruefungsleistungen: [{ note: 1.3 }],
                },
            },
        });
    });

    test('NotFoundError wird zu BAD_USER_INPUT im Feld errors', async () => {
        const { service, query } = setup();
        service.findById.mockRejectedValue(new NotFoundError('Kein Studierender mit ID 999'));
        const { status, body } = await query('{ student(id: "999") { id } }');

        expect(status).toBe(200);
        expect(body.data).toBeNull();
        expect(body.errors?.[0]).toMatchObject({
            message: 'Kein Studierender mit ID 999',
            extensions: { code: 'BAD_USER_INPUT' },
        });
    });

    test.each(['abc', '-1', '1e3'])('ungueltige ID %s ohne Service-Aufruf', async (id) => {
        const { service, query } = setup();
        const { body } = await query(`{ student(id: "${id}") { id } }`);

        expect(body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
        expect(service.findById).not.toHaveBeenCalled();
    });
});

describe('GraphQL-Fehlermaskierung', () => {
    test.each(['development', 'production', undefined])(
        'interne Fehler bleiben bei NODE_ENV=%s vollstaendig maskiert',
        async (environment) => {
            vi.stubEnv('NODE_ENV', environment);
            try {
                const { service, query } = setup();
                service.findById.mockRejectedValue(new Error('DB-Passwort falsch'));
                const { body } = await query('{ student(id: "1") { id } }');

                expect(body.errors).toHaveLength(1);
                expect(body.errors?.[0]).toMatchObject({
                    message: 'Unexpected error.',
                    extensions: { code: 'INTERNAL_SERVER_ERROR' },
                });
                expect(body.errors?.[0]?.extensions).not.toHaveProperty('originalError');
                expect(JSON.stringify(body)).not.toContain('DB-Passwort');
                expect(JSON.stringify(body)).not.toContain('stack');
            } finally {
                vi.unstubAllEnvs();
            }
        },
    );
});

describe('GraphQL-Query studenten', () => {
    test('ohne input werden alle Studierenden gesucht', async () => {
        const { service, query } = setup();
        const { body } = await query('{ studenten { matrikelnummer } }');

        expect(service.find).toHaveBeenCalledExactlyOnceWith({});
        expect(body).toStrictEqual({ data: { studenten: [{ matrikelnummer: '123456' }] } });
    });

    test('Suchparameter werden an den Service weitergegeben', async () => {
        const { service, query } = setup();
        await query('{ studenten(input: { nachname: "muster", plz: "76133" }) { id } }');

        expect(service.find).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ nachname: 'muster', plz: '76133' }),
        );
    });

    test('keine Treffer liefern BAD_USER_INPUT', async () => {
        const { service, query } = setup();
        service.find.mockRejectedValue(new NotFoundError('Keine Studierenden gefunden'));
        const { body } = await query('{ studenten(input: { nachname: "xyz" }) { id } }');

        expect(body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });

    test('unbekannte Felder lehnt GraphQL schon bei der Validierung ab', async () => {
        const { service, query } = setup();
        const { body } = await query('{ studenten { passwort } }');

        expect(body.errors?.[0]?.message).toContain('passwort');
        expect(service.find).not.toHaveBeenCalled();
    });
});
