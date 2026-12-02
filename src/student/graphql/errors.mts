// Bekannte Fehler aus Service und Security auf GraphQLError mit Code abbilden, wie im
// Beispiel der Vorlesung. Yoga uebernimmt sie in "errors"; andere Fehler maskiert Yoga.

import { ForbiddenError, UnauthorizedError } from '../../security/errors.mts';
import {
    NotFoundError,
    UniqueError,
    VersionInvalidError,
    VersionOutdatedError,
} from '../service/errors.mts';
import { GraphQLError } from 'graphql';
import { ZodError } from 'zod';

const graphQLError = (message: string, code: string) =>
    new GraphQLError(message, { extensions: { code } });

/** Liefert den passenden GraphQLError oder wirft unbekannte Fehler unveraendert weiter. */
export const toGraphQLError = (err: unknown): GraphQLError => {
    if (err instanceof UnauthorizedError) {
        return graphQLError(err.message, 'UNAUTHENTICATED');
    }
    if (err instanceof ForbiddenError) {
        return graphQLError(err.message, 'FORBIDDEN');
    }
    if (err instanceof ZodError) {
        const felder = err.issues.map((issue) => issue.path.join('.')).join(', ');
        return graphQLError(`Ungueltige Daten: ${felder}`, 'BAD_USER_INPUT');
    }
    if (
        err instanceof NotFoundError ||
        err instanceof UniqueError ||
        err instanceof VersionInvalidError ||
        err instanceof VersionOutdatedError
    ) {
        return graphQLError(err.message, 'BAD_USER_INPUT');
    }
    throw err;
};
