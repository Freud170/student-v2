import { describe, expect, test } from 'vitest';
import { type Page } from '../../../src/student/router/page.mts';
import { restURL } from '../constants.mts';

// -----------------------------------------------------------------------------
// T e s t d a t e n   (aus den CSV-Dateien, siehe setup.global.mts)
// -----------------------------------------------------------------------------
// IDs der 5 Studierenden in student.csv
// oxlint-disable-next-line no-magic-numbers
const IDS_TESTDATEN = [1, 20, 30, 40, 50];
const NOT_FOUND = 404;
const SECOND_PAGE = 2;
const teilNachnamen = [
    { suche: 'muster', anzahl: 2 },
    { suche: 'MANN', anzahl: 1 },
    { suche: 'er', anzahl: 4 },
];

type StudentResponse = {
    id: number;
    nachname: string;
    vorname: string;
    email: string;
    adresse: { plz: string; ort: string } | null;
    pruefungsleistungen: { modul: string; note: number; semester: string }[];
};

const suche = async (query: string) => {
    const response = await fetch(`${restURL}?${query}`);
    return { status: response.status, response };
};

// -----------------------------------------------------------------------------
// T e s t s
// -----------------------------------------------------------------------------
describe('GET /rest mit Query-Parametern', () => {
    test.concurrent('ohne Suchparameter alle Studierenden', async () => {
        // given
        // when
        const response = await fetch(restURL);

        // then
        expect(response.status).toBe(200);
        const body = ((await response.json()) as Page<StudentResponse>).content;
        // Die fuenf Fixture-IDs stehen vor den hoeheren IDs parallel angelegter Testdaten.
        expect(body.map((student) => student.id)).toStrictEqual(
            expect.arrayContaining(IDS_TESTDATEN),
        );
    });

    test.concurrent.each(teilNachnamen)(
        'Teil des Nachnamens "$suche" ohne Gross-/Kleinschreibung',
        async ({ suche: teil, anzahl }) => {
            // given
            expect.hasAssertions();

            // when
            const { status, response } = await suche(`nachname=${teil}`);

            // then
            expect(status).toBe(200);
            const body = ((await response.json()) as Page<StudentResponse>).content;
            expect(body).toHaveLength(anzahl);
            for (const { nachname } of body) {
                expect(nachname.toLowerCase()).toContain(teil.toLowerCase());
            }
        },
    );

    test.concurrent('vorhandene Email', async () => {
        // given
        const email = 'erika.musterfrau@h-ka.de';

        // when
        const { status, response } = await suche(`email=${email}`);

        // then
        expect(status).toBe(200);
        const body = ((await response.json()) as Page<StudentResponse>).content;
        expect(body.map((student) => student.vorname)).toStrictEqual(['Erika']);
    });

    test.concurrent('PLZ und Nachname werden mit UND verknuepft', async () => {
        // given
        // when
        const { status, response } = await suche('plz=76133&nachname=muster');

        // then
        expect(status).toBe(200);
        const body = ((await response.json()) as Page<StudentResponse>).content;
        expect(body.map((student) => student.id)).toStrictEqual([1]);
    });
});

describe('GET /rest ohne Treffer', () => {
    test.concurrent.each(['nachname=xyz', 'matrikelnummer=12', 'plz=1234', 'farbe=blau'])(
        'keine Treffer oder ungueltige Suchparameter bei %s',
        async (query) => {
            // given
            // when
            const { status } = await suche(query);

            // then
            expect(status).toBe(NOT_FOUND);
        },
    );
});

describe('GET /rest mit Paging', () => {
    test('gefilterte Seiten enthalten alle Treffer genau einmal und die letzte Seite ist kuerzer', async () => {
        expect.hasAssertions();
        const pageSize = 3;
        const schmidtId = 30;
        const expectedIds = IDS_TESTDATEN.filter((id) => id !== schmidtId);
        const pages = await Promise.all(
            [1, SECOND_PAGE].map(async (page) => {
                const response = await fetch(
                    `${restURL}?nachname=er&page=${page}&size=${pageSize}`,
                );
                expect(response.status).toBe(200);
                return (await response.json()) as Page<StudentResponse>;
            }),
        );
        for (const [number, body] of pages.entries()) {
            expect(body.page).toStrictEqual({
                number,
                size: pageSize,
                totalElements: expectedIds.length,
                totalPages: 2,
            });
        }
        expect(pages[0]?.content).toHaveLength(pageSize);
        expect(pages[1]?.content).toHaveLength(1);
        expect(pages.flatMap(({ content }) => content.map(({ id }) => id))).toStrictEqual(
            expectedIds,
        );
    });

    test.each(IDS_TESTDATEN.slice(0, SECOND_PAGE))(
        'Groesse 1 erhaelt das ganze Aggregate %i',
        async (id) => {
            const number = IDS_TESTDATEN.indexOf(id);
            const response = await fetch(`${restURL}?nachname=muster&page=${number + 1}&size=1`);
            const body = (await response.json()) as Page<StudentResponse>;
            expect(response.status).toBe(200);
            expect(body.page).toStrictEqual({ number, size: 1, totalElements: 2, totalPages: 2 });
            expect(body.content.map((student) => student.id)).toStrictEqual([id]);
            const byId = await fetch(`${restURL}/${id}`);
            expect(body.content[0]).toStrictEqual(await byId.json());
        },
    );

    test('Adressfilter zaehlen Studierende und eine Seite hinter dem Ende liefert 404', async () => {
        const response = await fetch(`${restURL}?plz=76133&nachname=muster&size=1`);
        const body = (await response.json()) as Page<StudentResponse>;
        expect(body.page).toStrictEqual({ number: 0, size: 1, totalElements: 1, totalPages: 1 });
        expect(body.content.map(({ id }) => id)).toStrictEqual([1]);
        const empty = await fetch(`${restURL}?plz=76133&nachname=muster&size=1&page=2`);
        expect(empty.status).toBe(NOT_FOUND);
    });

    test('ungueltiges Paging faellt auf Standardwerte zurueck', async () => {
        const response = await fetch(`${restURL}?nachname=muster&page=abc&size=101`);
        const body = (await response.json()) as Page<StudentResponse>;
        expect(response.status).toBe(200);
        expect(body.page).toStrictEqual({ number: 0, size: 5, totalElements: 2, totalPages: 1 });
    });
});
