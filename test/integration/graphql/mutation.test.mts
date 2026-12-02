import { describe, expect, inject, test } from 'vitest';
import { baseURL } from '../constants.mts';

// Eigene Daten mit Matrikelnummern 71xxxx (siehe student-fixture.mts); Nachname und PLZ
// treffen keine Suche der parallel laufenden Testdateien.
const graphqlURL = `${baseURL}/graphql`;
const input = (matrikelnummer: string) => `{ matrikelnummer: "${matrikelnummer}",
    nachname: "Neu", vorname: "Nora", email: "graphql.${matrikelnummer}@h-ka.de",
    username: "graphql${matrikelnummer}", adresse: { plz: "53111", ort: "Bonn" },
    pruefungsleistungen: [{ modul: "Datenbanken", note: 1.3, semester: "SS 2026" }] }`;

type GraphQLResponse = {
    data?: Record<string, Record<string, unknown> | null> | null;
    errors?: { extensions?: { code?: string } }[];
};

const mutation = async (text: string, token?: 'adminToken' | 'studentToken') => {
    const response = await fetch(graphqlURL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token === undefined ? {} : { Authorization: `Bearer ${inject(token)}` }),
        },
        body: JSON.stringify({ query: `mutation { ${text} }` }),
    });
    return (await response.json()) as GraphQLResponse;
};

describe('GraphQL-Mutationen mit echtem Backend', () => {
    test('create, update und delete als admin', async () => {
        // given / when: anlegen
        const created = await mutation(`create(input: ${input('710001')}) { id }`, 'adminToken');
        const id = created.data?.['create']?.['id'];
        expect(id).toMatch(/^[1-9]\d*$/u);

        // aendern mit der aktuellen Version 0
        const updated = await mutation(
            `update(id: "${String(id)}", version: 0, input: ${input('710001')}) { version }`,
            'adminToken',
        );
        expect(updated.data).toStrictEqual({ update: { version: 1 } });

        // loeschen; danach ist der Studierende nicht mehr lesbar
        const deleted = await mutation(`delete(id: "${String(id)}") { success }`, 'adminToken');
        expect(deleted.data).toStrictEqual({ delete: { success: true } });
        const gelesen = await fetch(`${baseURL}/rest/${String(id)}`);
        expect(gelesen.status).toBe(404);
    });

    test('ohne Token: UNAUTHENTICATED', async () => {
        const body = await mutation(`create(input: ${input('710002')}) { id }`);
        expect(body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    });

    test('student darf anlegen, aber nicht loeschen: FORBIDDEN', async () => {
        const created = await mutation(`create(input: ${input('710003')}) { id }`, 'studentToken');
        const id = String(created.data?.['create']?.['id']);
        const body = await mutation(`delete(id: "${id}") { success }`, 'studentToken');
        expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    });

    test('veraltete Version: BAD_USER_INPUT', async () => {
        const created = await mutation(`create(input: ${input('710004')}) { id }`, 'adminToken');
        const id = String(created.data?.['create']?.['id']);
        const body = await mutation(
            `update(id: "${id}", version: 7, input: ${input('710004')}) { version }`,
            'adminToken',
        );
        expect(body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });
});
