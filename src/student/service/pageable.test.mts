import { describe, expect, test } from 'vitest';
import { createPageable } from './pageable.mts';

describe('Paging-Parameter', () => {
    test('ohne Angaben erste Seite mit fuenf Eintraegen', () => {
        expect(createPageable()).toStrictEqual({ number: 0, size: 5 });
    });

    test.each([
        { number: '1', size: '1', expected: { number: 0, size: 1 } },
        { number: '3', size: '2', expected: { number: 2, size: 2 } },
        { number: 2, size: 100, expected: { number: 1, size: 100 } },
    ])('gueltige Angaben $number/$size', ({ number, size, expected }) => {
        expect(createPageable({ number, size })).toStrictEqual(expected);
    });

    test.each(['', 'abc', '1.5', '0', '-1', 'Infinity', '9007199254740992'])(
        'ungueltige Seite %s faellt auf Seite 1 zurueck',
        (number) => {
            expect(createPageable({ number, size: '2' })).toStrictEqual({ number: 0, size: 2 });
        },
    );

    test.each(['', 'abc', '1.5', '0', '-1', '101', 'Infinity', '9007199254740992'])(
        'ungueltige Groesse %s faellt auf 5 zurueck',
        (size) => {
            expect(createPageable({ number: '2', size })).toStrictEqual({ number: 1, size: 5 });
        },
    );

    test('ein nicht mehr exakt darstellbarer Offset faellt auf Seite 1 zurueck', () => {
        expect(createPageable({ number: Number.MAX_SAFE_INTEGER, size: 100 })).toStrictEqual({
            number: 0,
            size: 100,
        });
    });
});
