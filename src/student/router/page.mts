import { type Pageable, type Slice } from '../service/pageable.mts';

export type Page<T> = {
    readonly content: T[];
    readonly page: {
        readonly size: number;
        readonly number: number;
        readonly totalElements: number;
        readonly totalPages: number;
    };
};

// oxlint-disable-next-line func-style
export function createPage<T>(
    { content, totalElements }: Slice<T>,
    { number, size }: Pageable,
): Page<T> {
    return {
        content,
        page: { number, size, totalElements, totalPages: Math.ceil(totalElements / size) },
    };
}
