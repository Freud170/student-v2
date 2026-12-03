export const DEFAULT_PAGE_SIZE = 5;
export const MAX_PAGE_SIZE = 100;

/** Intern beginnt die Seitennummer bei 0, im Request bei 1. */
export type Pageable = { readonly number: number; readonly size: number };
export type PageableProps = {
    readonly number?: string | number | undefined;
    readonly size?: string | number | undefined;
};

export type Slice<T> = { readonly content: T[]; readonly totalElements: number };

/** Fehlende oder ungueltige Angaben fallen auf die erste Seite bzw. Groesse 5 zurueck. */
export const createPageable = ({ number, size }: PageableProps = {}): Pageable => {
    const requestedSize = Number(size);
    const pageSize =
        Number.isSafeInteger(requestedSize) && requestedSize >= 1 && requestedSize <= MAX_PAGE_SIZE
            ? requestedSize
            : DEFAULT_PAGE_SIZE;
    const requestedNumber = Number(number);
    // Auch das Produkt muss ohne Rundung als SQL-Offset darstellbar bleiben.
    const pageNumber =
        Number.isSafeInteger(requestedNumber) &&
        requestedNumber >= 1 &&
        Number.isSafeInteger((requestedNumber - 1) * pageSize)
            ? requestedNumber - 1
            : 0;
    return { number: pageNumber, size: pageSize };
};
