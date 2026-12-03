// GraphQL mit Yoga in Hono:
// POST /graphql reicht den Request an den Yoga-Server weiter.

import { type MutationService, createMutationHandlers } from './mutation-handler.mts';
import { createSchema, createYoga } from 'graphql-yoga';
import { Hono } from 'hono';
import { type RoleCheck } from '../../security/roles-required.mts';
import { type StudentService } from '../service/student-service.mts';
import { type Suchparameter } from '../service/suchparameter.mts';
import { createQueryHandlers } from './query-handler.mts';
import { typeDefs } from './schema.mts';

// Yoga stellt jedem Resolver als 3. Argument den Kontext mit dem HTTP-Request bereit
type Context = { request: Request };
const authorization = ({ request }: Context) => request.headers.get('Authorization') ?? undefined;

export const createGraphqlRouter = (
    service: Pick<StudentService, 'find' | 'findById'>,
    writeService: MutationService,
    checkRoles: RoleCheck,
): Hono => {
    const queries = createQueryHandlers(service);
    const mutations = createMutationHandlers(writeService, checkRoles);

    // Resolver: zu jedem Feld von "Query" und "Mutation" im Schema die Funktion, die es
    // berechnet. Das 2. Argument enthaelt die Argumente der Abfrage, z.B. { id: "1" }.
    const resolvers = {
        Query: {
            student: (_: unknown, { id }: { id: string }) => queries.student(id),
            studenten: (_: unknown, { input }: { input?: Suchparameter | null }) =>
                queries.studenten(input),
        },
        Mutation: {
            create: (_: unknown, { input }: { input: unknown }, context: Context) =>
                mutations.create(input, authorization(context)),
            update: (
                _: unknown,
                args: { id: string; version: number; input: unknown },
                context: Context,
            ) => mutations.update(args, authorization(context)),
            delete: (_: unknown, { id }: { id: string }, context: Context) =>
                mutations.delete(id, authorization(context)),
        },
    };

    const yoga = createYoga({
        schema: createSchema({ typeDefs, resolvers }),
        graphqlEndpoint: '/graphql',
        // Auch im Entwicklungsmodus keine internen Fehlerdetails an Clients senden.
        maskedErrors: { isDev: false },
        // Pino protokolliert bereits jeden Request; keine Ausgabe von Yoga auf der Konsole
        logging: false,
    });

    const router = new Hono();
    router.post('/graphql', async (c) => {
        const response = await yoga.fetch(c.req.raw);
        // Als Hono-Response zurueckgeben, damit Middleware wie compress weiter greift
        return c.newResponse(response.body, response);
    });
    return router;
};
