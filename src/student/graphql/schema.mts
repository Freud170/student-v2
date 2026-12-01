// GraphQL-Schema in SDL ("Schema Definition Language"), angelehnt an das Beispiel der
// Vorlesung. Gelesen wird ohne Token; Mutationen folgen (#35).

export const typeDefs = /* GraphQL */ `
    "Studierendendaten lesen"
    type Query {
        student(id: ID!): Student!
        studenten(input: SuchparameterInput): [Student!]!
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
