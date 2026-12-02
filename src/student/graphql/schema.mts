// GraphQL-Schema in SDL ("Schema Definition Language"), angelehnt an das Beispiel der
// Vorlesung. Gelesen wird ohne Token; Mutationen brauchen ein Bearer-Token.

export const typeDefs = /* GraphQL */ `
    "Studierendendaten lesen"
    type Query {
        student(id: ID!): Student!
        studenten(input: SuchparameterInput): [Student!]!
    }

    "Studierende anlegen, aendern oder loeschen (Rollen wie bei REST)"
    type Mutation {
        create(input: StudentInput!): CreatePayload!
        update(id: ID!, version: Int!, input: StudentInput!): UpdatePayload!
        delete(id: ID!): DeletePayload!
    }

    "Generierte ID nach dem Neuanlegen"
    type CreatePayload {
        id: ID!
    }

    "Neue Version nach dem Aendern"
    type UpdatePayload {
        version: Int!
    }

    "Wurde ein Studierender geloescht?"
    type DeletePayload {
        success: Boolean!
    }

    "Daten fuer Neuanlegen und Aendern; geprueft wie bei REST mit Zod"
    input StudentInput {
        matrikelnummer: String!
        nachname: String!
        vorname: String!
        email: String!
        username: String!
        adresse: AdresseInput!
        pruefungsleistungen: [PruefungsleistungInput!]!
    }

    input AdresseInput {
        plz: String!
        ort: String!
    }

    input PruefungsleistungInput {
        modul: String!
        note: Float!
        semester: String!
    }

    "Studierende, wie sie gelesen werden"
    type Student {
        id: ID!
        version: Int!
        matrikelnummer: String!
        nachname: String!
        vorname: String!
        email: String!
        username: String!
        adresse: Adresse
        pruefungsleistungen: [Pruefungsleistung!]!
    }

    "Adresse eines Studierenden (1:1)"
    type Adresse {
        plz: String!
        ort: String!
    }

    "Pruefungsleistung eines Studierenden (1:N); die Note als Zahl, z.B. 1.3"
    type Pruefungsleistung {
        modul: String!
        note: Float!
        semester: String!
    }

    "Suchparameter wie bei GET /rest; alle Angaben sind optional"
    input SuchparameterInput {
        nachname: String
        vorname: String
        matrikelnummer: String
        email: String
        plz: String
        ort: String
    }
`;
