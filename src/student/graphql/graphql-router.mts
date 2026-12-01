// GraphQL mit Yoga in Hono, wie graphql-app.mts im Beispiel der Vorlesung:
// POST /graphql reicht den Request an den Yoga-Server weiter.

import { createSchema, createYoga } from 'graphql-yoga';
import { Hono } from 'hono';
import { type StudentService } from '../service/student-service.mts';
import { type Suchparameter } from '../service/suchparameter.mts';
import { createQueryHandlers } from './query-handler.mts';
import { typeDefs } from './schema.mts';

export const createGraphqlRouter = (service: Pick<StudentService, 'find' | 'findById'>): Hono => {
    const queries = createQueryHandlers(service);

    // Resolver: zu jedem Feld von "Query" im Schema die Funktion, die es berechnet.
    // Das 2. Argument enthaelt die Argumente der Abfrage, z.B. { id: "1" }.
    const resolvers = {
        Query: {
            student: (_: unknown, { id }: { id: string }) => queries.student(id),
            studenten: (_: unknown, { input }: { input?: Suchparameter | null }) =>
                queries.studenten(input),
        },
    };

    const yoga = createYoga({
        schema: createSchema({ typeDefs, resolvers }),
        graphqlEndpoint: '/graphql',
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
