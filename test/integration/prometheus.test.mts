import { describe, expect, test } from 'vitest';
import { baseURL } from './constants.mts';

// Der Endpunkt, den Prometheus abfragt, enthaelt auch die Requests anderer Testdateien
describe('Prometheus', () => {
    test('GET /prometheus zaehlt Requests pro Routenmuster', async () => {
        // given: mindestens ein Request auf eine Route mit ID
        await fetch(`${baseURL}/rest/1`);

        // when
        const response = await fetch(`${baseURL}/prometheus`);

        // then
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/u);
        const text = await response.text();
        expect(text).toMatch(/http_requests_total\{method="GET",path="\/rest\/:id",/u);
    });
});
