// Endpunkt, den Prometheus regelmaessig abfragt ("scrapen"), wie im Beispiel der Vorlesung
import { Hono } from 'hono';
import { register } from '@prometheus-io/client';

export const createPrometheusRouter = (): Hono => {
    const router = new Hono();
    router.get('/', async (c) =>
        // Textformat von Prometheus, z.B. "text/plain; version=0.0.4; charset=utf-8"
        c.text(await register.metrics(), 200, { 'Content-Type': register.contentType }),
    );
    return router;
};
