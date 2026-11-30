import { describe, expect, test, vi } from 'vitest';
import { Hono } from 'hono';
import { type StudentWriteService } from '../service/student-write-service.mts';
import { type TokenVerifier } from '../../security/token-verifier.mts';
import { createErrorHandler } from '../../error-handler.mts';
import { createRolesRequired } from '../../security/roles-required.mts';
import { createStudentWriteRouter } from './student-write-router.mts';
import { pino } from 'pino';

const ID = 50;
const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

// Router unter /rest mit Rollenpruefung und derselben Fehlerbehandlung wie in app.mts
const setup = (role = 'admin') => {
    const service = {
        create: vi.fn<StudentWriteService['create']>(),
        delete: vi.fn<StudentWriteService['delete']>().mockResolvedValue(true),
        update: vi.fn<StudentWriteService['update']>(),
    };
    const verifier = {
        verify: vi.fn<TokenVerifier['verify']>().mockResolvedValue({
            resource_access: { 'student-client': { roles: [role] } },
        }),
    };
    const rolesRequired = createRolesRequired(verifier, 'student-client');
    const app = new Hono().route('/rest', createStudentWriteRouter(service, rolesRequired));
    app.onError(createErrorHandler(pino({ level: 'silent' })));
    const remove = (
        id: number | string,
        headers: Record<string, string> = { Authorization: 'Bearer test-token' },
    ) => app.request(`/rest/${id}`, { method: 'DELETE', headers });
    return { service, verifier, remove };
};

describe('DELETE /rest/:id', () => {
    test('vorhandener Studierender wird geloescht: 204 ohne Body', async () => {
        const { service, remove } = setup();
        const response = await remove(ID);

        expect(response.status).toBe(NO_CONTENT);
        await expect(response.text()).resolves.toBe('');
        expect(service.delete).toHaveBeenCalledExactlyOnceWith(ID);
    });

    test('nicht vorhandener Studierender liefert ebenfalls 204', async () => {
        const { service, remove } = setup();
        service.delete.mockResolvedValue(false);
        const response = await remove(ID);

        expect(response.status).toBe(NO_CONTENT);
    });

    test.each(['abc', '-1', '1e3'])('ungueltige ID %s: 204 ohne Service-Aufruf', async (id) => {
        const { service, remove } = setup();
        const response = await remove(id);

        expect(response.status).toBe(NO_CONTENT);
        expect(service.delete).not.toHaveBeenCalled();
    });
});

describe('DELETE-Berechtigungen', () => {
    test('ohne Token 401 ohne Service-Aufruf', async () => {
        const { service, verifier, remove } = setup();
        const response = await remove(ID, {});

        expect(response.status).toBe(UNAUTHORIZED);
        expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
        expect(verifier.verify).not.toHaveBeenCalled();
        expect(service.delete).not.toHaveBeenCalled();
    });

    test('student darf nicht loeschen: 403', async () => {
        const { service, remove } = setup('student');
        const response = await remove(ID);

        expect(response.status).toBe(FORBIDDEN);
        expect(service.delete).not.toHaveBeenCalled();
    });
});
