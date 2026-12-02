// Lesende GraphQL-Resolver: rufen den vorhandenen StudentService auf und bilden
// NotFoundError auf einen GraphQLError ab (wie query-handler.mts im Beispiel der Vorlesung).

import { type StudentDTO, toStudentDTO } from '../router/student-dto.mts';
import { NotFoundError } from '../service/errors.mts';
import { type StudentService } from '../service/student-service.mts';
import { type Suchparameter } from '../service/suchparameter.mts';
import { toGraphQLError } from './errors.mts';

// In der Antwort von GraphQL ist die ID ein String
export type StudentGraphQL = Omit<StudentDTO, 'id' | 'erzeugt' | 'aktualisiert'> & { id: string };

const toStudentGraphQL = (dto: StudentDTO): StudentGraphQL => {
    const { id, erzeugt: _erzeugt, aktualisiert: _aktualisiert, ...rest } = dto;
    return { ...rest, id: String(id) };
};

export const createQueryHandlers = (service: Pick<StudentService, 'find' | 'findById'>) => {
    return {
        student: async (id: string): Promise<StudentGraphQL> => {
            // Wie bei GET /rest/:id nur Ziffern; z.B. "1e3" oder "abc" sind keine ID
            if (!/^\d+$/u.test(id)) {
                throw toGraphQLError(new NotFoundError(`Ungueltige ID ${id}`));
            }
            try {
                const student = await service.findById(Number(id));
                return toStudentGraphQL(toStudentDTO(student));
            } catch (err) {
                // NotFoundError -> BAD_USER_INPUT; andere Fehler maskiert Yoga
                throw toGraphQLError(err);
            }
        },

        studenten: async (input?: Suchparameter | null): Promise<StudentGraphQL[]> => {
            try {
                const students = await service.find(input ?? {});
                return students.map((student) => toStudentGraphQL(toStudentDTO(student)));
            } catch (err) {
                // NotFoundError -> BAD_USER_INPUT; andere Fehler maskiert Yoga
                throw toGraphQLError(err);
            }
        },
    };
};
