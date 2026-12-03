import { describe, expect, test, vi } from 'vitest';
import { Hono } from 'hono';
import { type Logger } from 'pino';
import { requestLogger } from './request-logger.mts';

const setup = () => {
    const logger = { info: vi.fn<Logger['info']>(), debug: vi.fn<Logger['debug']>() };
    const app = new Hono();
    app.use(requestLogger(logger as unknown as Logger));
    app.get('*', (c) => c.text('ok'));
    return { app, logger };
};

describe('Request-Logger', () => {
    test('normale Requests auf Level info', async () => {
        const { app, logger } = setup();
        await app.request('/rest/1');

        expect(logger.info).toHaveBeenCalledExactlyOnceWith(
            { method: 'GET', path: '/rest/1', status: 200 },
            'HTTP request',
        );
        expect(logger.debug).not.toHaveBeenCalled();
    });

    test('Abfragen von Prometheus nur auf Level debug', async () => {
        const { app, logger } = setup();
        await app.request('/prometheus');

        expect(logger.debug).toHaveBeenCalledOnce();
        expect(logger.info).not.toHaveBeenCalled();
    });
});
