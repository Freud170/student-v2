import { describe, expect, test } from 'vitest';
import { Hono } from 'hono';
import { createPrometheusRouter } from './prometheus-router.mts';
import { trackMetrics } from './prometheus-metrics.mts';

// Kleine App nur mit Middleware, einer Testroute und dem Endpunkt fuer Prometheus.
// Die Registry ist global; eigene Pfade (/test/...) halten die Zaehler unabhaengig.
const createTestApp = () => {
    const app = new Hono();
    app.use(trackMetrics);
    app.get('/test/:id', (c) => c.text('ok'));
    app.route('/prometheus', createPrometheusRouter());
    return app;
};

const metrics = async (app: Hono) => {
    const response = await app.request('/prometheus');
    return { response, text: await response.text() };
};

describe('Monitoring mit Prometheus', () => {
    test('GET /prometheus liefert das Textformat von Prometheus', async () => {
        const { response, text } = await metrics(createTestApp());

        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/u);
        // Standardmetriken von Node durch collectDefaultMetrics()
        expect(text).toContain('process_cpu_user_seconds_total');
    });

    test('Requests werden pro Routenmuster gezaehlt, nicht pro ID', async () => {
        const app = createTestApp();
        await app.request('/test/1');
        await app.request('/test/2');

        const { text } = await metrics(app);

        expect(text).toContain(
            'http_requests_total{method="GET",path="/test/:id",status_code="200"} 2',
        );
        expect(text).not.toContain('path="/test/1"');
    });

    test('die Dauer landet im Histogramm', async () => {
        const app = createTestApp();
        await app.request('/test/3');

        const { text } = await metrics(app);

        expect(text).toMatch(
            /http_request_duration_seconds_count\{method="GET",path="\/test\/:id",status_code="200"\} \d+/u,
        );
    });
});
