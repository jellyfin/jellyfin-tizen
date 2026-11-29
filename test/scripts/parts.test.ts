/**
 * The parts of the adapter (src/*.ts), joined in PARTS order by scripts/adapter.ts:
 * - every top-level declaration is used somewhere else in src/ (no dead code);
 * - a part only declares: what runs at load is in src/main.ts, the last part, so that no part
 *   uses at load a value that a later part has not declared yet (a TDZ error on the TV).
 * Heuristics on the source text, not a parser: enough for the style of src/.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PARTS } from '../../scripts/adapter.ts';

const srcDir = new URL('../../src/', import.meta.url);
const ENV = 'tizen-env.d.ts';

/**
 * Removes the comments: line ones first (not the // of a URL, after a colon), as they may hold a
 * /* (src/*.ts), then block ones
 */
export const stripComments = (code: string): string => code.replace(/(^|[^:\\])\/\/.*$/gm, '$1').replace(/\/\*[\s\S]*?\*\//g, '');

interface Declaration { name: string; kind: string; line: number }

/** Top-level declarations: they start at column 0 */
export function declarations(code: string): Declaration[] {
    const found: Declaration[] = [];
    code.split('\n').forEach((text, index) => {
        const match = /^(?:async\s+)?(function)\*?\s+([\w$]+)|^(const|let|var|class)\s+([\w$]+)/.exec(text);
        if (match) found.push({ kind: match[1] ?? match[3]!, name: match[2] ?? match[4]!, line: index + 1 });
    });
    return found;
}

/** Top-level lines that are not declarations, nor the end of one: statements run at load */
export function loadStatements(code: string): string[] {
    return code.split('\n').filter((text) => /^\S/.test(text) && !/^(?:(?:async\s+)?function\b|const\b|let\b|var\b|class\b|type\b|interface\b|declare\b|[}\])])/.test(text));
}

/**
 * Initializers of the top-level const/let/var that run at load (not functions): from the
 * declaration to the next top-level line
 */
export function loadInitializers(code: string): { name: string; code: string }[] {
    const lines = code.split('\n');
    const found: { name: string; code: string }[] = [];
    lines.forEach((text, index) => {
        const match = /^(?:const|let|var)\s+([\w$]+)[^=]*=(?!>)(.*)$/.exec(text);
        if (!match) return;
        let end = index + 1;
        while (end < lines.length && !/^[^\s}\])]/.test(lines[end]!)) end++;
        const initializer = [match[2]!, ...lines.slice(index + 1, end)].join('\n');
        const isFunction = /^\s*(?:async\s+)?(?:function\b|\([^()]*\)\s*(?::[^=]*)?=>|[\w$]+\s*=>)/.test(initializer);
        if (!isFunction) found.push({ name: match[1]!, code: withoutFunctionBodies(initializer) });
    });
    return found;
}

/**
 * The code without what runs later: the bodies of functions, arrow functions and methods (a
 * block after ")" or "=>", with an optional return type), and the arrow expression bodies
 */
export function withoutFunctionBodies(code: string): string {
    let result = '';
    for (let i = 0; i < code.length; i++) {
        if (code[i] === '{' && /(?:\)|=>)\s*(?::\s*[\w$<>[\]|., ]+)?\s*$/.test(result)) {
            let depth = 0;
            for (; i < code.length; i++) {
                if (code[i] === '{') depth++;
                else if (code[i] === '}' && --depth === 0) break;
            }
            result += '{}';
            continue;
        }
        result += code[i];
    }
    return result.replace(/=>\s*[^{\s][^,\n]*/g, '=> undefined');
}

/** Uses of a name: not a property (.name) nor an object key (name:) */
export const uses = (code: string, name: string): number =>
    [...code.matchAll(new RegExp('(?<![.\\w$])' + name.replace(/\$/g, '\\$') + '(?![\\w$])(?!\\s*:(?!:))', 'g'))].length;

const files = readdirSync(srcDir).filter((name) => name.endsWith('.ts') && name !== ENV);
const parts = new Map(files.map((name) => [name.replace(/\.ts$/, ''), stripComments(readFileSync(new URL(name, srcDir), 'utf8'))]));

test('the heuristics', () => {
    const code = [
        'const a = 1; // comment with b()',
        'let b: number[] = [',
        '    a',
        '];',
        'const f = (x: number): number => x;',
        'const g = async () => {',
        '};',
        'async function h(): Promise<void> {',
        '}',
        'class C {}',
        'type T = string;',
        'window.addEventListener("load", h);',
        'if (a) {',
        '}',
        'const u = "http://x"; /* c */'
    ].join('\n');
    const stripped = stripComments(code);
    assert.deepEqual(declarations(stripped).map(({ kind, name }) => kind + ' ' + name), ['const a', 'let b', 'const f', 'const g', 'function h', 'class C', 'const u']);
    assert.deepEqual(loadStatements(stripped), ['window.addEventListener("load", h);', 'if (a) {']);
    assert.deepEqual(loadInitializers(stripped).map(({ name }) => name), ['a', 'b', 'u']);
    assert.equal(uses('x.a; a(); {a: 1}; a ? b : c; a::', 'a'), 3);
    assert.equal(withoutFunctionBodies('{ x: a, m() { b(); }, n: (y): T => { c(); }, o: () => d, p: e }'), '{ x: a, m() {}, n: (y): T => {}, o: () => undefined, p: e }');
    assert.equal(stripComments('a(); // see src/*.ts\nb(); /* c */ d();'), 'a(); \nb();  d();');
});

test('the parts in src/ are the PARTS of scripts/adapter.ts', () => {
    assert.deepEqual([...parts.keys()].sort(), [...PARTS].sort());
});

test('every top-level declaration of src/ is used elsewhere in src/', () => {
    const unused = [...parts].flatMap(([part, code]) => declarations(code)
        .filter(({ name, line }) => {
            // Everything but the line of the declaration
            const lines = code.split('\n');
            lines[line - 1] = '';
            const elsewhere = [...parts].map(([other, otherCode]) => (other === part ? lines.join('\n') : otherCode)).join('\n');
            return uses(elsewhere, name) === 0;
        })
        .map(({ kind, name, line }) => 'src/' + part + '.ts:' + line + ' ' + kind + ' ' + name));
    assert.deepEqual(unused, []);
});

test('the parts only declare: what runs at load is in main, the last part', () => {
    const statements = [...parts].filter(([part]) => part !== 'main')
        .flatMap(([part, code]) => loadStatements(code).map((text) => 'src/' + part + '.ts: ' + text));
    assert.deepEqual(statements, []);
    assert.equal(PARTS[PARTS.length - 1], 'main');
});

test('no part uses at load a value of a later part', () => {
    const order = [...PARTS];
    const declaredIn = new Map<string, number>();
    for (const [part, code] of parts) for (const { name } of declarations(code)) declaredIn.set(name, order.indexOf(part));

    const early = [...parts].flatMap(([part, code]) => loadInitializers(code).flatMap(({ name, code: initializer }) =>
        [...declaredIn].filter(([used, index]) => index > order.indexOf(part) && uses(initializer, used) > 0)
            .map(([used]) => 'src/' + part + '.ts: ' + name + ' uses ' + used + ' of src/' + order[declaredIn.get(used)!] + '.ts')));
    assert.deepEqual(early, []);
});
