import { type Pool, type QueryConfig } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { StudentRepository } from './student-repository.mts';
import { drizzle } from 'drizzle-orm/node-postgres';
import { relations } from '../../db/relations.mts';

const ID = 50;

// Wie in den anderen Repository-Tests nur den pg-Treiber ersetzen: Drizzle erzeugt das SQL.
const setup = (rows: unknown[][]) => {
    const query = vi
        .fn<(config: QueryConfig, params: unknown[]) => Promise<{ rows: unknown[][] }>>()
        .mockResolvedValue({ rows });
    const db = drizzle({ client: { query } as unknown as Pool, relations });
    return { repository: new StudentRepository(db), query };
};

describe('StudentRepository: delete', () => {
    test('vorhandene ID wird mit einem parametrisierten DELETE geloescht', async () => {
        const { repository, query } = setup([[ID]]);
        await expect(repository.delete(ID)).resolves.toBe(true);

        expect(query).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                text: expect.stringMatching(
                    /^delete from "student"\."student" where "student"\."student"\."id" = \$1 returning "id"$/u,
                ),
            }),
            [ID],
        );
    });

    test('Adresse und Leistungen werden nicht einzeln geloescht (ON DELETE CASCADE)', async () => {
        const { repository, query } = setup([[ID]]);
        await repository.delete(ID);

        const sql = query.mock.calls[0]?.[0].text ?? '';
        expect(sql).not.toContain('adresse');
        expect(sql).not.toContain('pruefungsleistung');
    });

    test('nicht vorhandene ID liefert false', async () => {
        const { repository } = setup([]);
        await expect(repository.delete(ID)).resolves.toBe(false);
    });

    test('DB-Fehler werden weitergereicht', async () => {
        const { repository, query } = setup([]);
        const cause = new Error('DB nicht erreichbar');
        query.mockRejectedValue(cause);
        await expect(repository.delete(ID)).rejects.toMatchObject({ cause });
    });
});
