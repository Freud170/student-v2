// Testdaten und Identity-Sequenzen gemeinsam ersetzen; Tabellen und Rechte erhalten.
// COPY ... FROM liest Dateien auf dem DB-Server und benoetigt den Superuser.

import { type DbConfig } from '../db-config.mts';
import { type Logger } from 'pino';
import { createPool } from '../db.mts';
import { drizzle } from 'drizzle-orm/node-postgres';
import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';

// Dieselben SQL-Skripte wie bei der Einrichtung von PostgreSQL
const sqlURL = new URL('../../../extras/compose/postgres/init/student/sql/', import.meta.url);

const readScript = (name: string): Promise<string> => readFile(new URL(name, sqlURL), 'utf8');

export type DbPopulate = () => Promise<void>;

export const createDbPopulate =
    (config: DbConfig, logger: Logger): DbPopulate =>
    async () => {
        logger.warn('Die DB wird neu geladen');
        const [resetStatements, copyStatements] = await Promise.all([
            readScript('reset-data.sql'),
            readScript('copy-csv.sql'),
        ]);

        // Eigener, kurzlebiger Pool fuer den Superuser: nur fuer das Neuladen geoeffnet
        const adminPool = await createPool(config, config.admin, config.adminPasswordFile);
        try {
            await drizzle({ client: adminPool }).transaction(async (tx) => {
                // Nur lokale SQL-Skripte; ein Importfehler rollt auch TRUNCATE zurueck.
                await tx.execute(sql.raw(resetStatements));
                await tx.execute(sql.raw(copyStatements));
            });
        } finally {
            await adminPool.end();
        }
        logger.warn('Die DB wurde neu geladen');
    };
