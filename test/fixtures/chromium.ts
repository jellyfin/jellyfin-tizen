/**
 * Web APIs newer than Chromium 94, the browser of the oldest supported TV (Tizen 7): one list for
 * the static check of www/tizen.js (test/contract.test.ts) and for the harness
 * (test/helpers/adapter.ts), which removes them from the adapter realm on older TVs.
 *
 * Each entry: the first Chromium version with the API, a name for the failures, the pattern of its
 * use in the adapter code (comments removed), and what the harness removes from the adapter realm
 * before that version (paths from the global object, TypedArray for %TypedArray%). An entry without
 * remove is either not in the harness at all (AbortSignal, Element.checkVisibility) or emulated
 * by it (:has() selectors, URLSearchParams size): see sinceChromium() in test/helpers/adapter.ts.
 */
export interface LaterApi {
    readonly since: number;
    readonly name: string;
    readonly pattern: RegExp;
    readonly remove?: readonly string[];
}

const ITERATOR_HELPERS = ['map', 'filter', 'take', 'drop', 'flatMap', 'reduce', 'toArray', 'forEach', 'some', 'every', 'find'];
const SET_METHODS = ['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom'];

export const LATER_APIS: readonly LaterApi[] = [
    { since: 97, name: 'Array findLast', pattern: /\.findLast\(/, remove: ['Array.prototype.findLast', 'TypedArray.prototype.findLast'] },
    { since: 97, name: 'Array findLastIndex', pattern: /\.findLastIndex\(/, remove: ['Array.prototype.findLastIndex', 'TypedArray.prototype.findLastIndex'] },
    { since: 98, name: 'structuredClone', pattern: /\bstructuredClone\b/, remove: ['structuredClone'] },
    { since: 103, name: 'AbortSignal.timeout', pattern: /\bAbortSignal\.timeout\b/ },
    { since: 105, name: ':has() selectors', pattern: /:has\(/ },
    { since: 105, name: 'Element checkVisibility', pattern: /\.checkVisibility\(/ },
    { since: 110, name: 'Array toReversed', pattern: /\.toReversed\(/, remove: ['Array.prototype.toReversed', 'TypedArray.prototype.toReversed'] },
    { since: 110, name: 'Array toSorted', pattern: /\.toSorted\(/, remove: ['Array.prototype.toSorted', 'TypedArray.prototype.toSorted'] },
    { since: 110, name: 'Array toSpliced', pattern: /\.toSpliced\(/, remove: ['Array.prototype.toSpliced'] },
    { since: 110, name: 'Array with', pattern: /\.with\(/, remove: ['Array.prototype.with', 'TypedArray.prototype.with'] },
    { since: 111, name: 'String isWellFormed', pattern: /\.isWellFormed\(/, remove: ['String.prototype.isWellFormed'] },
    { since: 111, name: 'String toWellFormed', pattern: /\.toWellFormed\(/, remove: ['String.prototype.toWellFormed'] },
    { since: 113, name: 'URLSearchParams size', pattern: /\.searchParams\.size\b|\bURLSearchParams\b[^;]*\.size\b/, remove: ['URLSearchParams.prototype.size'] },
    {
        since: 114, name: 'ArrayBuffer transfer', pattern: /\.(?:transfer|transferToFixedLength)\(|\.detached\b/,
        remove: ['ArrayBuffer.prototype.transfer', 'ArrayBuffer.prototype.transferToFixedLength', 'ArrayBuffer.prototype.detached']
    },
    { since: 116, name: 'AbortSignal.any', pattern: /\bAbortSignal\.any\b/ },
    { since: 117, name: 'Object.groupBy', pattern: /\bObject\.groupBy\b/, remove: ['Object.groupBy'] },
    { since: 117, name: 'Map.groupBy', pattern: /\bMap\.groupBy\b/, remove: ['Map.groupBy'] },
    { since: 119, name: 'Promise.withResolvers', pattern: /\bPromise\.withResolvers\b/, remove: ['Promise.withResolvers'] },
    { since: 120, name: 'URL.canParse', pattern: /\bURL\.canParse\b/, remove: ['URL.canParse'] },
    { since: 121, name: 'Array.fromAsync', pattern: /\bArray\.fromAsync\b/, remove: ['Array.fromAsync'] },
    {
        since: 122, name: 'Set methods', pattern: new RegExp('\\.(?:' + SET_METHODS.join('|') + ')\\('),
        remove: SET_METHODS.map((name) => 'Set.prototype.' + name)
    },
    {
        // The helpers before the global: they are removed from Iterator.prototype
        since: 122, name: 'Iterator helpers',
        pattern: new RegExp('\\bIterator\\b|\\.(?:values|keys|entries)\\(\\)\\.(?:' + ITERATOR_HELPERS.join('|') + ')\\('),
        remove: [...ITERATOR_HELPERS.map((name) => 'Iterator.prototype.' + name), 'Iterator.from', 'Iterator']
    },
    { since: 126, name: 'URL.parse', pattern: /\bURL\.parse\(/, remove: ['URL.parse'] },
    { since: 128, name: 'Promise.try', pattern: /\bPromise\.try\b/, remove: ['Promise.try'] },
    { since: 134, name: 'Error.isError', pattern: /\bError\.isError\b/, remove: ['Error.isError'] },
    {
        since: 135, name: 'Float16Array', pattern: /\bFloat16Array\b|\bMath\.f16round\b|\.(?:get|set)Float16\(/,
        remove: ['Float16Array', 'Math.f16round', 'DataView.prototype.getFloat16', 'DataView.prototype.setFloat16']
    },
    { since: 136, name: 'RegExp.escape', pattern: /\bRegExp\.escape\b/, remove: ['RegExp.escape'] }
];

/** First Chromium version of an API of the list, by its name */
export function sinceChromium(name: string): number {
    const api = LATER_APIS.find((entry) => entry.name === name);
    if (!api) throw new Error('No API ' + name + ' in test/fixtures/chromium.ts');
    return api.since;
}
