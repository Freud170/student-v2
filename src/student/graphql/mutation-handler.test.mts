import { ForbiddenError, UnauthorizedError } from '../../security/errors.mts';
import { NotFoundError, UniqueError, VersionOutdatedError } from '../service/errors.mts';
import { describe, expect, test, vi } from 'vitest';
import { type RoleCheck } from '../../security/roles-required.mts';
import { type StudentService } from '../service/student-service.mts';
import { type StudentWriteService } from '../service/student-write-service.mts';
import { createGraphqlRouter } from './graphql-router.mts';

const NEUE_ID = 1000;
const NEUE_VERSION = 1;
const ID = 50;
const INPUT = `{ matrikelnummer: "777781", nachname: "Neu", vorname: "Nora",
    email: "nora.graphql@h-ka.de", username: "nora-graphql",
    adresse: { plz: "53111", ort: "Bonn" },
    pruefungsleistungen: [{ modul: "Datenbanken", note: 1.3, semester: "SS 2026" }] }`;

type GraphQLResponse = {
    data?: Record<string, unknown> | null;
    errors?: { message: string; extensions?: { code?: string } }[];
};

// Router mit Service- und Rollen-Mock; die Rollenpruefung selbst testet roles-required
const setup = () => {
    const service = {
        find: vi.fn<StudentService['find']>(),
        findById: vi.fn<StudentService['findById']>(),
    };
    const writeService = {
        create: vi.fn<StudentWriteService['create']>().mockResolvedValue(NEUE_ID),
        delete: vi.fn<StudentWriteService['delete']>().mockResolvedValue(true),
        update: vi.fn<StudentWriteService['update']>().mockResolvedValue(NEUE_VERSION),
    };
    const checkRoles = vi.fn<RoleCheck>().mockResolvedValue(undefined);
    const router = createGraphqlRouter(service, writeService, checkRoles);
    const mutation = async (text: string) => {
        const response = await router.request('/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
            body: JSON.stringify({ query: `mutation { ${text} }` }),
        });
        return (await response.json()) as GraphQLResponse;
    };
    const code = (body: GraphQLResponse) => body.errors?.[0]?.extensions?.code;
    return { writeService, checkRoles, mutation, code };
};

describe('GraphQL-Mutation create', () => {
    test('legt an und liefert die neue ID; Rollen admin oder student', async () => {
        const { writeService, checkRoles, mutation } = setup();
        const body = await mutation(`create(input: ${INPUT}) { id }`);

        expect(body).toStrictEqual({ data: { create: { id: String(NEUE_ID) } } });
        expect(checkRoles).toHaveBeenCalledExactlyOnceWith('Bearer test-token', [
            'admin',
            'student',
        ]);
        expect(writeService.create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                matrikelnummer: '777781',
                adresse: { plz: '53111', ort: 'Bonn' },
            }),
        );
    });

    test('ungueltige Daten: BAD_USER_INPUT ohne Service-Aufruf', async () => {
        const { writeService, mutation, code } = setup();
        const body = await mutation(`create(input: ${INPUT.replace('"777781"', '"12"')}) { id }`);

        expect(code(body)).toBe('BAD_USER_INPUT');
        expect(body.errors?.[0]?.message).toContain('matrikelnummer');
        expect(writeService.create).not.toHaveBeenCalled();
    });

    test('vergebene Email: BAD_USER_INPUT', async () => {
        const { writeService, mutation, code } = setup();
        writeService.create.mockRejectedValue(new UniqueError('email', 'x@h-ka.de'));
        const body = await mutation(`create(input: ${INPUT}) { id }`);

        expect(code(body)).toBe('BAD_USER_INPUT');
    });

    test.each([
        { fehler: new UnauthorizedError(), erwartet: 'UNAUTHENTICATED' },
        { fehler: new ForbiddenError(), erwartet: 'FORBIDDEN' },
    ])('Rollenpruefung schlaegt fehl: $erwartet', async ({ fehler, erwartet }) => {
        const { writeService, checkRoles, mutation, code } = setup();
        checkRoles.mockRejectedValue(fehler);
        const body = await mutation(`create(input: ${INPUT}) { id }`);

        expect(code(body)).toBe(erwartet);
        expect(writeService.create).not.toHaveBeenCalled();
    });
});

describe('GraphQL-Mutation update: ID und Rollen', () => {
    test.each(['"50"', '"050"', '50'])(
        'update akzeptiert ID %s und uebergibt die Version wie einen If-Match-Header',
        async (id) => {
            const { writeService, mutation } = setup();
            const body = await mutation(
                `update(id: ${id}, version: 0, input: ${INPUT}) { version }`,
            );

            expect(body).toStrictEqual({ data: { update: { version: NEUE_VERSION } } });
            expect(writeService.update).toHaveBeenCalledExactlyOnceWith(
                ID,
                expect.anything(),
                '"0"',
            );
        },
    );

    test.each(['5e1', '0x32', '50.0', '+50', ' 50 ', '', 'abc', '-50'])(
        'update mit ungueltiger ID %s: BAD_USER_INPUT ohne Schreibzugriff',
        async (id) => {
            const { writeService, checkRoles, mutation, code } = setup();
            const body = await mutation(
                `update(id: "${id}", version: 0, input: ${INPUT}) { version }`,
            );

            expect(code(body)).toBe('BAD_USER_INPUT');
            expect(body.data).toBeNull();
            expect(checkRoles).toHaveBeenCalledExactlyOnceWith('Bearer test-token', [
                'admin',
                'student',
            ]);
            expect(writeService.update).not.toHaveBeenCalled();
        },
    );

    test.each([
        { fehler: new UnauthorizedError(), erwartet: 'UNAUTHENTICATED' },
        { fehler: new ForbiddenError(), erwartet: 'FORBIDDEN' },
    ])('update prueft Rollen vor der ID: $erwartet', async ({ fehler, erwartet }) => {
        const { writeService, checkRoles, mutation, code } = setup();
        checkRoles.mockRejectedValue(fehler);
        const body = await mutation(`update(id: "5e1", version: 0, input: ${INPUT}) { version }`);

        expect(code(body)).toBe(erwartet);
        expect(writeService.update).not.toHaveBeenCalled();
    });
});

describe('GraphQL-Mutation update: Service-Fehler', () => {
    test('update mit unbekanntem Fehler maskiert interne Details', async () => {
        const { writeService, mutation } = setup();
        writeService.update.mockRejectedValue(new Error('Interne DB-Details'));
        const body = await mutation(`update(id: "50", version: 0, input: ${INPUT}) { version }`);

        expect(body.data).toBeNull();
        expect(body.errors?.[0]?.message).not.toContain('Interne DB-Details');
    });

    test.each([new VersionOutdatedError(), new NotFoundError('unbekannt')])(
        'update mit Konflikt oder unbekannter ID: BAD_USER_INPUT (%s)',
        async (fehler) => {
            const { writeService, mutation, code } = setup();
            writeService.update.mockRejectedValue(fehler);
            const body = await mutation(
                `update(id: "50", version: 0, input: ${INPUT}) { version }`,
            );

            expect(code(body)).toBe('BAD_USER_INPUT');
        },
    );
});

describe('GraphQL-Mutation delete', () => {
    test('delete nur als admin; liefert success', async () => {
        const { writeService, checkRoles, mutation } = setup();
        const body = await mutation('delete(id: "50") { success }');

        expect(body).toStrictEqual({ data: { delete: { success: true } } });
        expect(checkRoles).toHaveBeenCalledExactlyOnceWith('Bearer test-token', ['admin']);
        expect(writeService.delete).toHaveBeenCalledExactlyOnceWith(ID);
    });

    test('delete mit ungueltiger ID: success false ohne Service-Aufruf', async () => {
        const { writeService, mutation } = setup();
        const body = await mutation('delete(id: "abc") { success }');

        expect(body).toStrictEqual({ data: { delete: { success: false } } });
        expect(writeService.delete).not.toHaveBeenCalled();
    });
});
