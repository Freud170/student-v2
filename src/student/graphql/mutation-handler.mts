// Schreibende GraphQL-Resolver: create/update fuer admin|student, delete nur fuer admin.

import { NotFoundError } from '../service/errors.mts';
import { type RoleCheck } from '../../security/roles-required.mts';
import { StudentNeuSchema } from '../validation/student-validation.mts';
import { type StudentWriteService } from '../service/student-write-service.mts';
import { toGraphQLError } from './errors.mts';

export type MutationService = Pick<StudentWriteService, 'create' | 'delete' | 'update'>;

// Bekannte Fehler als GraphQLError mit Code, unbekannte unveraendert (Yoga maskiert sie)
const mitFehlerabbildung = async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
        return await fn();
    } catch (err) {
        throw toGraphQLError(err);
    }
};

export const createMutationHandlers = (service: MutationService, checkRoles: RoleCheck) => {
    return {
        create: (input: unknown, authorization: string | undefined) =>
            mitFehlerabbildung(async () => {
                await checkRoles(authorization, ['admin', 'student']);
                const id = await service.create(StudentNeuSchema.parse(input));
                return { id: String(id) };
            }),

        // Die Version kommt als Argument; der Service erwartet sie wie im If-Match-Header
        update: (
            { id, version, input }: { id: string; version: number; input: unknown },
            authorization: string | undefined,
        ) =>
            mitFehlerabbildung(async () => {
                await checkRoles(authorization, ['admin', 'student']);
                // Vor Number pruefen, damit z.B. "5e1" nicht zu Student 50 fuehrt.
                if (!/^\d+$/u.test(id)) {
                    throw new NotFoundError('Ungueltige ID');
                }
                const neueVersion = await service.update(Number(id), input, `"${version}"`);
                return { version: neueVersion };
            }),

        delete: (id: string, authorization: string | undefined) =>
            mitFehlerabbildung(async () => {
                await checkRoles(authorization, ['admin']);
                // Wie bei REST: ungueltige IDs sind kein Fehler, sondern "nichts geloescht"
                const success = /^\d+$/u.test(id) ? await service.delete(Number(id)) : false;
                return { success };
            }),
    };
};
