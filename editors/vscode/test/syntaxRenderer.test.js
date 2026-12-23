'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
    createRenderer,
    createPresentationText,
    stripPresentationMarks,
    sourceOffsetFromPresentation,
    presentationOffsetFromSource,
    LRM,
    RLM,
} = require('../media/syntaxRenderer');

const root = path.resolve(__dirname, '..');
const surface = JSON.parse(fs.readFileSync(path.join(root, 'resources', 'syntax-surface.json'), 'utf8'));
const renderer = createRenderer(surface);

function visibleText(html) {
    return html
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

test('renderer preserves the exact visible SultanC source', () => {
    const source = 'عرف الرئيسية(): عدد {\n    ليكن س: عدد = 2;\n}\n';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.doesNotMatch(html, /[\u202A-\u202E\u2066-\u2069]/u);
});

test('paired delimiters stay bidi-native so RTL opening and closing braces match the textarea', () => {
    const source = 'عام بنية عقد_دلالي_بدائي {\n    عدد_الحجج: طبيعي,\n}\n';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.match(html, /<span class="syntax-punctuation">\{<\/span>/);
    assert.match(html, /<span class="syntax-punctuation">\}<\/span>\n/);
    assert.doesNotMatch(html, /syntax-technical[^>]*>\{<\/bdi>/);
    assert.doesNotMatch(html, /syntax-technical[^>]*>\}<\/bdi>/);
});

test('RTL arrow points with the RTL control flow without changing source bytes', () => {
    const source = 'طابق س مع {\n| مفتاح_صياغة.رسالة_خطأ_نحوي -> {\n    إذا س <= ص { أرجع س; };\n}\n';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.match(html, /<bdi class="syntax-operator syntax-technical syntax-rtl-arrow" dir="ltr">-&gt;<\/bdi>/);
    assert.match(html, /<bdi class="syntax-operator syntax-technical" dir="ltr">&lt;=<\/bdi>/);
});

test('LTR arrow keeps its normal right-pointing presentation', () => {
    const source = 'match value {\n| 2 -> { return 2; }\n}';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.match(html, /<bdi class="syntax-operator syntax-technical" dir="ltr">-&gt;<\/bdi>/);
    assert.doesNotMatch(html, /syntax-rtl-arrow/);
});

test('RTL arrow presentation uses visual mirroring only', () => {
    const css = fs.readFileSync(path.join(root, 'media', 'editor.css'), 'utf8');
    assert.match(css, /\.syntax-rtl-arrow[\s\S]*transform:\s*scaleX\(-1\)/);
});

test('all Latin identifiers remain one LTR run when embedded in Arabic code', () => {
    const source = 'عرف compare_byte_vectors_lexicographically(أ: مؤشر): منطقي {\n    أرجع helper_name(أ);\n}\n';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.match(html, /<bdi class="syntax-function syntax-ltr-identifier" dir="ltr">compare_byte_vectors_lexicographically<\/bdi>/);
    assert.match(html, /<bdi class="syntax-function syntax-ltr-identifier" dir="ltr">helper_name<\/bdi>/);
});

test('English-first declarations remain naturally LTR', () => {
    const source = 'public alias byte_vectors_equal = متجه_بايتات_متساويان;';
    const html = renderer.render(source);
    assert.match(html, /<span class="syntax-typeName">byte_vectors_equal<\/span>/);
    assert.doesNotMatch(html, /syntax-typeName syntax-ltr-identifier[^>]*>byte_vectors_equal/);
    assert.equal(visibleText(html), source);
});

test('numbers remain source-native while highlighted', () => {
    const source = 'أرجع 0;\nليكن س = 0xFF_FF;';
    const html = renderer.render(source);
    assert.equal(visibleText(html), source);
    assert.match(html, /<span class="syntax-number">0<\/span>/);
    assert.match(html, /<span class="syntax-number">0xFF_FF<\/span>/);
});

test('Kashida remains presentation-equivalent to the compiler identifier policy', () => {
    const normal = renderer.render('أرجع 1;');
    const stretched = renderer.render('أر\u0640ج\u0640ع 1;');
    assert.match(normal, /syntax-control/);
    assert.match(stretched, /syntax-control/);
    assert.equal(renderer.canonicalIdentifier('أر\u0640ج\u0640ع'), renderer.canonicalIdentifier('أرجع'));
    // The Alef forms are one letter to the compiler.
    assert.equal(renderer.render('ارجع 1;').replace('ارجع', 'أرجع'), normal);
});

// The class each piece of a source gets, as `class:text`, blanks left out.
function pieces(source) {
    return [...renderer.render(source).matchAll(/<(?:span|bdi) class="syntax-([A-Za-z]+)[^>]*>([^<]*)</g)]
        .map(([, kind, text]) => `${kind}:${visibleText(text)}`);
}

test('every keyword of the surface is highlighted in both spellings', () => {
    for (const { token, english, arabic } of surface.keywords) {
        for (const word of [english, arabic]) {
            const [first] = pieces(`${word} `);
            assert.ok(first && first.endsWith(`:${word}`) && !first.startsWith('ltr'), `${token} ${word}: ${first}`);
            // After a dot any of them is a member's name.
            assert.ok(!pieces(`x.${word}`).some((piece) => piece.endsWith(`:${word}`)
                && !piece.startsWith('ltr')), `member ${word}`);
        }
    }
});

test('every operator of the surface is one operator', () => {
    for (const operator of surface.operators) {
        const kind = '()[]{};,،'.includes(operator) ? 'punctuation' : 'operator';
        assert.deepEqual(pieces(`1 ${operator} 2`), ['number:1', `${kind}:${operator}`, 'number:2']);
    }
});

test('numbers follow the lexer: lowercase prefixes, exponents without a point', () => {
    assert.deepEqual(pieces('1e5'), ['number:1e5']);
    assert.deepEqual(pieces('1.5e-3'), ['number:1.5e-3']);
    assert.deepEqual(pieces('0b10_01'), ['number:0b10_01']);
    assert.equal(pieces('0XFF')[0], 'number:0');
    assert.deepEqual(pieces('0..10'), ['number:0', 'operator:.', 'operator:.', 'number:10']);
});

test('raw strings nest, span lines and have no escapes', () => {
    const source = 'ليكن س: نص = «أ\\» + «ب «{» \n ج»;\nأرجع س;';
    assert.deepEqual(pieces(source).filter((piece) => piece.startsWith('string:')), ['string:«أ\\»', 'string:«ب «{» \n ج»']);
    assert.ok(pieces(source).includes('control:أرجع'));
    assert.equal(visibleText(renderer.render(source)), source);
    // A brace inside a string's later line opens no block.
    const lines = 'عرف ا() {\n    «a\n{ b»\n}';
    assert.equal(createPresentationText(lines, 'ltr').split('\n')[3][0], RLM);
});

test('lifetimes and characters are told apart', () => {
    assert.deepEqual(pieces("&'a T"), ['operator:&', "punctuation:'", 'lifetime:a']);
    assert.deepEqual(pieces("&'ع نص").slice(0, 3), ['operator:&', "punctuation:'", 'lifetime:ع']);
    for (const literal of ["'a'", "'ع'", "'{'"]) assert.deepEqual(pieces(literal), [`string:${literal}`]);
    for (const escape of ['\\n', '\\x41', '\\u0627']) assert.deepEqual(pieces(`'${escape}'`), ["string:'", `escape:${escape}`, "string:'"]);
});

test('attributes, macros and their captures', () => {
    assert.equal(pieces('@@test')[0], 'attribute:@@test');
    assert.equal(pieces('@@اختبار')[0], 'attribute:@@اختبار');
    assert.deepEqual(pieces('macro twice { ($v: expr) -> { $v } }').slice(0, 2), ['keyword:macro', 'function:twice']);
    assert.deepEqual(pieces('مجمل ضعف { ($ق: تعبير) -> { $ق } }').filter((piece) => /metavariable|function/.test(piece)),
        ['function:ضعف', 'metavariable:$ق', 'metavariable:$ق']);
    assert.equal(pieces('twice!(1)')[0], 'function:twice!');
    assert.deepEqual(pieces('a != (b)'), ['operator:!=', 'punctuation:(', 'punctuation:)']);
});

test('contextual words are highlighted where the parser reads them, and are names elsewhere', () => {
    const has = (source, piece) => assert.ok(pieces(source).includes(piece), `${source}: ${pieces(source)}`);
    const hasNot = (source, word) => assert.ok(!pieces(source).some((piece) => /^(?:control|keyword|typeName|self):/.test(piece)
        && piece.endsWith(`:${word}`)), source);
    has('for i in 0..3 {', 'keyword:in');
    has('لكل ف في 0..3 {', 'keyword:في');
    hasNot('let in: int = 1;', 'in');
    has('def f<T>(x: T): T where T: Ord {', 'keyword:where');
    has('عرف د<م>(س: م): م حيث م: مرتب {', 'keyword:حيث');
    hasNot('where := 1;', 'where');
    has('let q: Tokens = quote { x };', 'keyword:quote');
    has('let x: option int = y;', 'typeName:option');
    has('ليكن س: متجه نص = [];', 'typeName:متجه');
    has('option.some(x)', 'typeName:option');
    hasNot('option := 1;', 'option');
    has('return self;', 'self:self');
    has('هذا.س', 'self:هذا');
    has('type Handle = opaque;', 'keyword:opaque');
});

test('editor keeps per-line plaintext bidi plus targeted Latin isolation', () => {
    const css = fs.readFileSync(path.join(root, 'media', 'editor.css'), 'utf8');
    assert.match(css, /unicode-bidi:\s*plaintext/);
    assert.match(css, /\.syntax-ltr-identifier[\s\S]*unicode-bidi:\s*isolate/);
});


test('punctuation-only closing brace inherits its RTL block direction', () => {
    const source = [
        'عام بنية تجهيز_معامل_تجميعي_ذراع {',
        '    المعرف: معرف_قيمة_مسير,',
        '    public_alias: byte_vectors_equal,',
        '}',
    ].join('\n');
    const presentation = createPresentationText(source, 'rtl');
    const lines = presentation.split('\n');

    assert.equal(lines[0][0], RLM);
    assert.equal(lines[1][0], RLM);
    // Even though the immediately preceding member starts LTR, the block closer
    // uses the direction of the matching Arabic opening brace.
    assert.equal(lines[2][0], LRM);
    assert.equal(lines[3][0], RLM);
    assert.equal(stripPresentationMarks(presentation), source);
});

test('punctuation-only closing brace inherits its LTR block direction', () => {
    const source = [
        'public struct Example {',
        '    الحقل: طبيعي,',
        '}',
    ].join('\n');
    const presentation = createPresentationText(source, 'ltr');
    const lines = presentation.split('\n');

    assert.equal(lines[0][0], LRM);
    assert.equal(lines[1][0], RLM);
    assert.equal(lines[2][0], LRM);
    assert.equal(stripPresentationMarks(presentation), source);
});

test('presentation direction anchors never change source offsets or persisted text', () => {
    const source = 'عام بنية مثال {\n    قيمة: طبيعي,\n}';
    const presentation = createPresentationText(source, 'rtl');

    for (let offset = 0; offset <= source.length; offset += 1) {
        const presentationOffset = presentationOffsetFromSource(presentation, offset);
        assert.equal(sourceOffsetFromPresentation(presentation, presentationOffset), offset);
    }
    assert.equal(stripPresentationMarks(presentation), source);
});

test('dotted Latin module paths stay one LTR run in Arabic lines', () => {
    const html = renderer.render('استورد compiler.source.provenance;');
    assert.match(html, /<bdi class="syntax-ltr-identifier syntax-module-path" dir="ltr"><span class="syntax-namespace">compiler<\/span>.*provenance<\/span><\/bdi>/);
    assert.equal(visibleText(html), 'استورد compiler.source.provenance;');
});

// Each word has the colour of its meaning.
test('each word of a declaration has the colour of its meaning', () => {
    const purple = new Set(['control', 'storage', 'functionKeyword', 'modifier', 'keyword', 'numericType']);
    const words = (source) => pieces(source).filter((piece) => !/^(?:operator|punctuation|angle):/.test(piece))
        .map((piece) => (purple.has(piece.split(':')[0]) ? `keyword:${piece.split(':')[1]}` : piece));
    assert.deepEqual(words('public def add(target: &mutable account, n: int): bool { return false; }'), [
        'keyword:public', 'keyword:def', 'function:add', 'parameter:target', 'keyword:mutable', 'typeName:account',
        'parameter:n', 'keyword:int', 'type:bool', 'keyword:return', 'literal:false',
    ]);
    assert.deepEqual(words('عام عرف أضف(الهدف: &متغير حساب, ن: عدد): منطقي { أرجع خطأ; }'), [
        'keyword:عام', 'keyword:عرف', 'function:أضف', 'parameter:الهدف', 'keyword:متغير', 'typeName:حساب',
        'parameter:ن', 'keyword:عدد', 'type:منطقي', 'keyword:أرجع', 'literal:خطأ',
    ]);
    assert.deepEqual(words('import std.io.print_line;'), ['keyword:import', 'namespace:std', 'namespace:io', 'typeName:print_line']);
    assert.deepEqual(words('from std.text import trim, concat;'), ['keyword:from', 'namespace:std', 'namespace:text', 'keyword:import', 'typeName:trim', 'typeName:concat']);
    assert.deepEqual(words('استورد المكتبة.دخ.اطبع_سطر;'), ['keyword:استورد', 'namespace:المكتبة', 'namespace:دخ', 'typeName:اطبع_سطر']);
    assert.deepEqual(words('module net { ar: شبكة };'), ['keyword:module', 'moduleName:net', 'moduleName:شبكة']);
    assert.deepEqual(words('struct pair { a: int, b: point }'), ['keyword:struct', 'typeName:pair', 'keyword:int', 'typeName:point']);
    assert.deepEqual(words('impl<T: clone> describe for pair<T> {'), ['keyword:impl', 'typeName:T', 'typeName:clone', 'typeName:describe', 'keyword:for', 'typeName:pair', 'typeName:T']);
});

test('names are types only where a type stands', () => {
    const types = (source) => pieces(source).filter((piece) => piece.startsWith('typeName:')).map((piece) => piece.slice(9));
    assert.deepEqual(types('let p: point = { x: a, y: b }; c := d;'), ['point']);
    assert.deepEqual(types('let f = fn(a: left, b: int): right -> a + b;'), ['left', 'right']);
    assert.deepEqual(types('def f(a: left = first, b: right) { c(d: e); }'), ['left', 'right']);
    assert.deepEqual(types('let x: { a: one, b: two } = y; z;'), ['one', 'two']);
    assert.deepEqual(types('return v as &shape + w;'), ['shape']);
    assert.deepEqual(types('import a.b as c; d;'), ['b', 'c']);
    assert.deepEqual(types('if (a < b && c > d) { e; }'), []);
    assert.deepEqual(types('trait plus<rhs = other> {'), ['plus', 'rhs', 'other']);
    assert.deepEqual(types('def f(width alias w: size) {'), ['size']);
    // An unfinished signature does not colour what follows it.
    assert.deepEqual(types('def f(a: left\nlet b: int = c + d;'), ['left']);
});
