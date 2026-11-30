import { describe, expect, test, vi } from 'vitest';
import { type StudentRepository } from '../repository/student-repository.mts';
import { StudentWriteService } from './student-write-service.mts';
import { pino } from 'pino';

const ID = 50;
const MAX_INTEGER = 2_147_483_647;
const KOMMAZAHL = 1.5;

const setup = () => {
    const repository = {
        create: vi.fn<StudentRepository['create']>(),
        delete: vi.fn<StudentRepository['delete']>().mockResolvedValue(true),
        existsBy: vi.fn<StudentRepository['existsBy']>(),
        findById: vi.fn<StudentRepository['findById']>(),
        update: vi.fn<StudentRepository['update']>(),
    };
    const service = new StudentWriteService(pino({ level: 'silent' }), repository);
    return { repository, service };
};

describe('StudentWriteService: delete', () => {
    test('vorhandener Studierender wird geloescht', async () => {
        const { service, repository } = setup();
        await expect(service.delete(ID)).resolves.toBe(true);
        expect(repository.delete).toHaveBeenCalledExactlyOnceWith(ID);
    });

    test('nicht vorhandener Studierender ist kein Fehler', async () => {
        const { service, repository } = setup();
        repository.delete.mockResolvedValue(false);
        await expect(service.delete(ID)).resolves.toBe(false);
    });

    test.each([0, -1, KOMMAZAHL, Number.NaN, MAX_INTEGER + 1])(
        'ungueltige ID %d fuehrt zu keinem DB-Zugriff',
        async (id) => {
            const { service, repository } = setup();
            await expect(service.delete(id)).resolves.toBe(false);
            expect(repository.delete).not.toHaveBeenCalled();
        },
    );

    test('DB-Fehler werden weitergereicht', async () => {
        const { service, repository } = setup();
        const err = new Error('DB nicht erreichbar');
        repository.delete.mockRejectedValue(err);
        await expect(service.delete(ID)).rejects.toBe(err);
    });
});
