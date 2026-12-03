import { type Pageable, type Slice } from './pageable.mts';
import { type Suchparameter, SuchparameterSchema } from './suchparameter.mts';
import { type Logger } from 'pino';
import { NotFoundError } from './errors.mts';
import { type Student } from '../entity/student.mts';
import { StudentIdSchema } from '../validation/student-validation.mts';
import { type StudentRepository } from '../repository/student-repository.mts';

/** Validiert Suchkriterien vor dem Persistenzzugriff auf das Student-Aggregate. */
export class StudentService {
    readonly #logger: Logger;
    readonly #repository: Pick<StudentRepository, 'find' | 'findById' | 'findPage'>;

    public constructor(
        logger: Logger,
        repository: Pick<StudentRepository, 'find' | 'findById' | 'findPage'>,
    ) {
        this.#logger = logger;
        this.#repository = repository;
    }

    /** @throws NotFoundError bei ungueltiger oder unbekannter ID */
    async findById(id: number): Promise<Student> {
        this.#logger.debug('findById');
        const result = StudentIdSchema.safeParse(id);
        if (!result.success) {
            throw new NotFoundError(`Ungueltige ID ${id}`);
        }

        const student = await this.#repository.findById(result.data);
        if (student === undefined) {
            throw new NotFoundError(`Es gibt keinen Studierenden mit der ID ${id}`);
        }
        return student;
    }

    /** @throws NotFoundError bei ungueltigen Suchparametern oder ohne Treffer */
    async find(params: Suchparameter = {}): Promise<Student[]> {
        this.#logger.debug('find');
        const result = SuchparameterSchema.safeParse(params);
        if (!result.success) {
            throw new NotFoundError('Ungueltige Suchparameter');
        }

        const students = await this.#repository.find(result.data);
        if (students.length === 0) {
            throw new NotFoundError('Keine Studierenden gefunden');
        }
        return students;
    }

    /** @throws NotFoundError bei ungueltigen Suchparametern oder einer leeren Seite */
    async findPage(params: Suchparameter, pageable: Pageable): Promise<Slice<Student>> {
        this.#logger.debug('findPage');
        const result = SuchparameterSchema.safeParse(params);
        if (!result.success) {
            throw new NotFoundError('Ungueltige Suchparameter');
        }
        const slice = await this.#repository.findPage(result.data, pageable);
        if (slice.content.length === 0) {
            throw new NotFoundError('Keine Studierenden auf dieser Seite gefunden');
        }
        return slice;
    }
}
