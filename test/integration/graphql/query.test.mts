import { describe, expect, test } from 'vitest';
import { baseURL } from '../constants.mts';

// -----------------------------------------------------------------------------
// T e s t d a t e n   (CSV-Daten; GraphQL liest nur, daher keine eigenen Fixtures)
// -----------------------------------------------------------------------------
const graphqlURL = `${baseURL}/graphql`;
const ID_NICHT_VORHANDEN = '999999';
// IDs der 5 Studierenden in student.csv; andere Testdateien legen parallel weitere an
const IDS_TESTDATEN = ['1', '20', '30', '40', '50'];

type GraphQLResponse = {
    data?: Record<string, unknown> | null;
    errors?: { message: string; extensions?: { code?: string } }[];
};

// Bei GraphQL immer POST mit der Abfrage im JSON-Body; auch Fehler kommen mit Status 200
const query = async (text: string) => {
    const response = await fetch(graphqlURL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: text }),
    });
    return { status: response.status, body: (await response.json()) as GraphQLResponse };
};

// -----------------------------------------------------------------------------
// T e s t s
// -----------------------------------------------------------------------------
describe('GraphQL-Query student', () => {
    test.concurrent('Studierender mit ID 20 inklusive Adresse, ohne Token', async () => {
        // given
        // when
        const { status, body } = await query(
            '{ student(id: "20") { id matrikelnummer nachname adresse { plz ort } pruefungsleistungen { modul } } }',
        );

        // then
        expect(status).toBe(200);
        expect(body.errors).toBeUndefined();
        expect(body.data).toStrictEqual({
            student: {
                id: '20',
                matrikelnummer: '654321',
                nachname: 'Musterfrau',
                adresse: { plz: '76131', ort: 'Karlsruhe' },
                pruefungsleistungen: [],
            },
        });
    });

    test.concurrent('Noten kommen als Zahl', async () => {
        // given
        // when
        const { body } = await query('{ student(id: "1") { pruefungsleistungen { note } } }');

        // then
        expect(body.data).toStrictEqual({
            student: { pruefungsleistungen: [{ note: 1.3 }, { note: 2 }] },
        });
    });

    test.concurrent('nicht vorhandene ID liefert BAD_USER_INPUT', async () => {
        // given
        // when
        const { status, body } = await query(`{ student(id: "${ID_NICHT_VORHANDEN}") { id } }`);

        // then
        expect(status).toBe(200);
        expect(body.data).toBeNull();
        expect(body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });
});

describe('GraphQL-Query studenten', () => {
    test.concurrent('ohne input alle Studierenden der Testdaten', async () => {
        // given
        // when
        const { body } = await query('{ studenten { id } }');

        // then
        const studenten = (body.data?.['studenten'] ?? []) as { id: string }[];
        expect(studenten.map((student) => student.id)).toStrictEqual(
            expect.arrayContaining(IDS_TESTDATEN),
        );
    });

    test.concurrent('Teil des Nachnamens', async () => {
        // given
        // when
        const { body } = await query('{ studenten(input: { nachname: "muster" }) { nachname } }');

        // then
        expect(body.data).toStrictEqual({
            studenten: [{ nachname: 'Mustermann' }, { nachname: 'Musterfrau' }],
        });
    });

    test.concurrent('vorhandene Email', async () => {
        // given
        // when
        const { body } = await query(
            '{ studenten(input: { email: "erika.musterfrau@h-ka.de" }) { vorname } }',
        );

        // then
        expect(body.data).toStrictEqual({ studenten: [{ vorname: 'Erika' }] });
    });

    test.concurrent('nicht vorhandener Nachname liefert BAD_USER_INPUT', async () => {
        // given
        // when
        const { body } = await query('{ studenten(input: { nachname: "xyz" }) { id } }');

        // then
        expect(body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });
});
