import { describe, expect, inject, test } from 'vitest';
import { createStudentFixture } from '../student-fixture.mts';
import { restURL } from '../constants.mts';

// -----------------------------------------------------------------------------
// T e s t d a t e n
// -----------------------------------------------------------------------------
// Jeder Test loescht ein eigenes Aggregat (69xxxx, siehe student-fixture.mts) statt der
// CSV-Testdaten, die andere Testdateien parallel lesen.
const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const ID_NICHT_VORHANDEN = 999_999;

const remove = (url: string, token?: 'adminToken' | 'studentToken') =>
    fetch(url, {
        method: 'DELETE',
        headers: token === undefined ? {} : { Authorization: `Bearer ${inject(token)}` },
    });

// -----------------------------------------------------------------------------
// T e s t s
// -----------------------------------------------------------------------------
describe('DELETE /rest/:id mit echtem Backend', () => {
    test('admin loescht einen Studierenden; danach ist er nicht mehr lesbar', async () => {
        // given
        const { location } = await createStudentFixture('690001');

        // when
        const response = await remove(location, 'adminToken');

        // then
        expect(response.status).toBe(NO_CONTENT);
        await expect(response.text()).resolves.toBe('');
        const gelesen = await fetch(location);
        expect(gelesen.status).toBe(NOT_FOUND);
    });

    test('zweites Loeschen und nicht vorhandene ID liefern ebenfalls 204', async () => {
        // given
        const { location } = await createStudentFixture('690002');
        await remove(location, 'adminToken');

        // when
        const nochmal = await remove(location, 'adminToken');
        const nichtVorhanden = await remove(`${restURL}/${ID_NICHT_VORHANDEN}`, 'adminToken');

        // then
        expect(nochmal.status).toBe(NO_CONTENT);
        expect(nichtVorhanden.status).toBe(NO_CONTENT);
    });

    test('ohne Token 401; der Studierende bleibt erhalten', async () => {
        // given
        const { location } = await createStudentFixture('690003');

        // when
        const response = await remove(location);

        // then
        expect(response.status).toBe(UNAUTHORIZED);
        expect((await fetch(location)).status).toBe(200);
    });

    test('student darf nicht loeschen: 403; der Studierende bleibt erhalten', async () => {
        // given
        const { location } = await createStudentFixture('690004');

        // when
        const response = await remove(location, 'studentToken');

        // then
        expect(response.status).toBe(FORBIDDEN);
        expect((await fetch(location)).status).toBe(200);
    });
});
