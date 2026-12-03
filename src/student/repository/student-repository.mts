import { DrizzleQueryError, type SQL, and, asc, count, eq, inArray, ne, sql } from 'drizzle-orm';
import { type Pageable, type Slice } from '../service/pageable.mts';
import { adresseTable, pruefungsleistungTable, studentTable } from '../../db/schema.mts';
import { type Database } from '../../config/db.mts';
import { DatabaseError } from 'pg';
import { type Student } from '../entity/student.mts';
import { type Suchparameter } from '../service/suchparameter.mts';
import { UniqueError } from '../service/errors.mts';
import { buildWhere } from './build-where.mts';

// Daten fuer INSERT ohne generierte Spalten (id, version) und ohne Fremdschluessel
export type StudentCreate = {
    student: Omit<typeof studentTable.$inferInsert, 'id' | 'version'>;
    adresse: Omit<typeof adresseTable.$inferInsert, 'id' | 'studentId'>;
    pruefungsleistungen: Omit<typeof pruefungsleistungTable.$inferInsert, 'id' | 'studentId'>[];
};

// Vollstaendige fachliche Daten; Version und Zeitstempel setzt das Repository.
export type StudentUpdate = {
    student: Omit<StudentCreate['student'], 'erzeugt' | 'aktualisiert'>;
    adresse: StudentCreate['adresse'];
    pruefungsleistungen: StudentCreate['pruefungsleistungen'];
};

// Spalten, die eindeutig sein muessen (UNIQUE bzw. fachlich eindeutig)
export type UniqueSpalte = 'email' | 'matrikelnummer' | 'username';

// Nur bekannte Constraints des Aggregats als fachlichen Konflikt behandeln.
// SQL, Parameter und PostgreSQL-Detailmeldungen bleiben im urspruenglichen Fehler.
const throwWriteError = (
    err: unknown,
    student: Pick<StudentCreate['student'], UniqueSpalte>,
): never => {
    const cause = err instanceof DrizzleQueryError ? err.cause : err;
    if (
        cause instanceof DatabaseError &&
        cause.code === '23505' &&
        cause.schema === 'student' &&
        cause.table === 'student'
    ) {
        const constraints = {
            student_email_key: 'email',
            student_matrikelnummer_key: 'matrikelnummer',
            student_username_key: 'username',
        } as const;
        for (const [constraint, spalte] of Object.entries(constraints)) {
            if (cause.constraint === constraint) {
                throw new UniqueError(spalte, student[spalte]);
            }
        }
    }
    throw err;
};

/** Persistenzzugriff auf das Student-Aggregate ueber den gemeinsamen Drizzle-Client. */
export class StudentRepository {
    readonly #db: Database['db'];

    constructor(db: Database['db']) {
        this.#db = db;
    }

    /** Legt Student, Adresse und Pruefungsleistungen in einer Transaktion an. */
    async create({ student, adresse, pruefungsleistungen }: StudentCreate): Promise<number> {
        // Schlaegt ein INSERT fehl, wird die ganze Transaktion zurueckgerollt.
        try {
            return await this.#db.transaction(async (tx) => {
                const [row] = await tx
                    .insert(studentTable)
                    .values(student)
                    .returning({ id: studentTable.id });
                if (row === undefined) {
                    throw new Error('Der Studierende wurde nicht angelegt.');
                }
                const studentId = row.id;

                await tx.insert(adresseTable).values({ ...adresse, studentId });
                // Ein INSERT mit leerer Werteliste waere ungueltiges SQL
                if (pruefungsleistungen.length > 0) {
                    await tx.insert(pruefungsleistungTable).values(
                        pruefungsleistungen.map((leistung) => {
                            return { ...leistung, studentId };
                        }),
                    );
                }
                return studentId;
            });
        } catch (err) {
            return throwWriteError(err, student);
        }
    }

    /**
     * Ersetzt die fachlichen Daten des Aggregats in einer Transaktion.
     * @returns neue Version oder undefined, wenn ID und Version nicht zusammen passen
     */
    async update(
        id: number,
        version: number,
        { student, adresse, pruefungsleistungen }: StudentUpdate,
    ): Promise<number | undefined> {
        try {
            return await this.#db.transaction(async (tx) => {
                // Der Versionsvergleich muss Teil des UPDATE sein: kein getrenntes Lesen/Schreiben.
                const [updated] = await tx
                    .update(studentTable)
                    .set({
                        ...student,
                        version: sql`${studentTable.version} + 1`,
                        aktualisiert: sql`now()`,
                    })
                    .where(and(eq(studentTable.id, id), eq(studentTable.version, version)))
                    .returning({ version: studentTable.version });
                if (updated === undefined) {
                    // Kein Treffer: auch die zugehoerigen Daten bleiben unveraendert.
                    return undefined;
                }

                // Eine vorhandene Adresse behaelt ihre ID; eine fehlende wird angelegt.
                await tx
                    .insert(adresseTable)
                    .values({ ...adresse, studentId: id })
                    .onConflictDoUpdate({ target: adresseTable.studentId, set: adresse });

                // Leistungen werden als vollstaendige Liste ohne eigene IDs uebergeben.
                await tx
                    .delete(pruefungsleistungTable)
                    .where(eq(pruefungsleistungTable.studentId, id));
                if (pruefungsleistungen.length > 0) {
                    await tx.insert(pruefungsleistungTable).values(
                        pruefungsleistungen.map((leistung) => {
                            return { ...leistung, studentId: id };
                        }),
                    );
                }
                return updated.version;
            });
        } catch (err) {
            return throwWriteError(err, student);
        }
    }

    /**
     * Loescht einen Studierenden; Adresse und Pruefungsleistungen entfernt die Datenbank
     * per ON DELETE CASCADE (create-table.sql). Ein einzelnes DELETE braucht keine Transaktion.
     * @returns true, falls ein Datensatz geloescht wurde, sonst false
     */
    async delete(id: number): Promise<boolean> {
        const [row] = await this.#db
            .delete(studentTable)
            .where(eq(studentTable.id, id))
            .returning({ id: studentTable.id });
        return row !== undefined;
    }

    /** Gibt es diesen Wert bereits? Beim Aendern die eigene ID ausschliessen. */
    async existsBy(spalte: UniqueSpalte, wert: string, eigeneId?: number): Promise<boolean> {
        const [row] = await this.#db
            .select({ id: studentTable.id })
            .from(studentTable)
            .where(
                and(
                    eq(studentTable[spalte], wert),
                    eigeneId === undefined ? undefined : ne(studentTable.id, eigeneId),
                ),
            )
            .limit(1);
        return row !== undefined;
    }

    async findById(id: number): Promise<Student | undefined> {
        const [student] = await this.#find(eq(studentTable.id, id));
        return student;
    }

    find(params: Suchparameter = {}): Promise<Student[]> {
        return this.#find(buildWhere(params));
    }

    /** Zaehlt und begrenzt Studierende, bevor die 1:N-Beziehung geladen wird. */
    findPage(params: Suchparameter, { number, size }: Pageable): Promise<Slice<Student>> {
        const where = buildWhere(params);
        return this.#db.transaction(
            async (tx) => {
                const [total] = await tx
                    .select({ count: count() })
                    .from(studentTable)
                    .leftJoin(adresseTable, eq(studentTable.id, adresseTable.studentId))
                    .where(where);
                const ids = await tx
                    .select({ id: studentTable.id })
                    .from(studentTable)
                    .leftJoin(adresseTable, eq(studentTable.id, adresseTable.studentId))
                    .where(where)
                    .orderBy(asc(studentTable.id))
                    .limit(size)
                    .offset(number * size);
                const content =
                    ids.length === 0
                        ? []
                        : await this.#find(
                              inArray(
                                  studentTable.id,
                                  ids.map(({ id }) => id),
                              ),
                              tx,
                          );
                return { content, totalElements: total?.count ?? 0 };
            },
            { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
    }

    async #find(
        where: SQL | undefined,
        db: Pick<Database['db'], 'select'> = this.#db,
    ): Promise<Student[]> {
        const rows = await db
            .select({
                student: studentTable,
                adresse: adresseTable,
                pruefungsleistung: pruefungsleistungTable,
            })
            .from(studentTable)
            .leftJoin(adresseTable, eq(studentTable.id, adresseTable.studentId))
            .leftJoin(pruefungsleistungTable, eq(studentTable.id, pruefungsleistungTable.studentId))
            .where(where)
            // Kein LIMIT auf Join-Zeilen: alle Leistungen des Studierenden mitladen.
            .orderBy(asc(studentTable.id), asc(pruefungsleistungTable.id));

        const students = new Map<number, Student>();
        for (const row of rows) {
            let student = students.get(row.student.id);
            if (student === undefined) {
                student = { ...row.student, adresse: row.adresse, pruefungsleistungen: [] };
                students.set(student.id, student);
            }
            if (row.pruefungsleistung !== null) {
                student.pruefungsleistungen.push(row.pruefungsleistung);
            }
        }
        return [...students.values()];
    }
}
