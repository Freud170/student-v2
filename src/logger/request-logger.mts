import { type Logger } from 'pino';
import { type MiddlewareHandler } from 'hono';
import { defineMiddleware } from 'hono/factory';

// Prometheus fragt alle paar Sekunden ab; diese Requests nur auf Level "debug" loggen
const METRICS_PATH = '/prometheus';

/** Keine Query-Werte, Bodies, Cookies oder Authorization-Header protokollieren. */
export const requestLogger = (logger: Logger): MiddlewareHandler =>
    defineMiddleware(async (c, next) => {
        await next(); // oxlint-disable-line node/callback-return
        const level = c.req.path === METRICS_PATH ? 'debug' : 'info';
        logger[level](
            { method: c.req.method, path: c.req.path, status: c.res.status },
            'HTTP request',
        );
    });
