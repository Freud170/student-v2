// Metriken fuer Prometheus, angelehnt an src/monitoring/prometheus-metrics.mts im Beispiel
// der Vorlesung. Die Metriken liegen in der globalen Registry "register" des Clients.
import { Counter, Histogram, collectDefaultMetrics } from '@prometheus-io/client';
import { defineMiddleware } from 'hono/factory';
import { routePath } from 'hono/route';

const MILLIS_PER_SECOND = 1000;

// Standardmetriken von Node, z.B. CPU, Heap und Verzoegerung der Event Loop
collectDefaultMetrics();

const labelNames = ['method', 'path', 'status_code'] as const;

// Metrik: gesamte Anzahl an HTTP-Requests
const httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'Gesamte Anzahl an HTTP-Requests',
    labelNames,
});

// Metrik: Histogramm mit der Dauer von HTTP-Requests in Sekunden
const httpRequestDurationSeconds = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Dauer von HTTP-Requests in Sekunden',
    labelNames,
    // oxlint-disable-next-line no-magic-numbers
    buckets: [0.1, 0.3, 0.5, 0.7, 1, 3, 5, 7, 10],
});

/**
 * Middleware, die fuer jeden Request Anzahl und Dauer erfasst.
 * Abweichend vom Beispiel der Vorlesung ist "path" das Routenmuster (z.B. /rest/:id)
 * statt des konkreten Pfads, damit nicht jede ID eine eigene Zeitreihe erzeugt.
 */
export const trackMetrics = defineMiddleware(async (c, next) => {
    const start = performance.now();
    await next(); // oxlint-disable-line node/callback-return

    // -1: die zuletzt passende Route, d.h. der Handler statt dieser Middleware ("*")
    const labels = { method: c.req.method, path: routePath(c, -1), status_code: c.res.status };
    httpRequestsTotal.inc(labels);
    httpRequestDurationSeconds.observe(labels, (performance.now() - start) / MILLIS_PER_SECOND);
});
