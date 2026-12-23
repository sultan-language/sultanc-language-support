/**
 * Tree-sitter grammar for SultanC.
 *
 * Editor-integration component: it follows the compiler's recursive-descent
 * parser (compiler/sultanc_parse/src/parser) closely enough for highlighting,
 * folding, indentation and outline, and it is deliberately more permissive
 * than the compiler where a stricter rule would buy no editor value (statement
 * expressions, attribute placement). It performs no name resolution or type
 * checking: semantics stay in the compiler and sultanc-analyzer.
 *
 * Keyword spellings are not written here. They are read from
 * ../metadata/syntax-surface.json, which tools/sync-from-compiler.sh
 * generates from the compiler's sources, so Arabic and English spellings stay
 * identical to the compiler's.
 *
 * A reserved word after `.`, or where a module is named, is a name to the
 * compiler (parser/names.sn خذ_اسما_سياقيا). No rule says so here: where only
 * an identifier is valid, tree-sitter reads a keyword as the `word` token.
 */

/* eslint-disable no-undef */
const SURFACE = require('../metadata/syntax-surface.json');

const POLICY = SURFACE.identifierPolicy;
// canonical code point -> code points with the same identifier identity.
const SAME_IDENTITY = {};
for (const n of POLICY.normalizedCodepoints || []) {
  (SAME_IDENTITY[n.to] = SAME_IDENTITY[n.to] || [n.to]).push(n.from);
}

function hex(cp) {
  return `\\u{${cp.toString(16)}}`;
}

/**
 * Every spelling the compiler's lexer accepts for a word under identifier
 * identity: the Alef forms آ أ إ ا are one letter
 * (identifier_policy_registry.def). Keywords stay string tokens so
 * tree-sitter's keyword extraction keeps `دالة_مسير` one identifier.
 * Kashida inside a keyword (`عـرف`) is the one identity rule a string
 * token cannot express; such code parses as an identifier.
 */
function identitySpellings(word) {
  let forms = [''];
  for (const ch of word) {
    const cp = ch.codePointAt(0);
    let group = null;
    for (const members of Object.values(SAME_IDENTITY)) {
      if (members.includes(cp)) group = members;
    }
    const options = group ? group.map((c) => String.fromCodePoint(c)) : [ch];
    forms = forms.flatMap((f) => options.map((o) => f + o));
  }
  return forms;
}

/**
 * Both spellings of a word. The English spelling and the canonical Arabic
 * spelling are the node names; the Alef forms the compiler also accepts are
 * aliased to the canonical Arabic node, so queries name each word once per
 * language.
 */
function bilingual({ english, arabic }) {
  const variants = identitySpellings(arabic).filter((w) => w !== arabic);
  return choice(english, arabic, ...variants.map((w) => alias(w, arabic)));
}

// Each word is a hidden rule of its own: written in place, its spellings
// would multiply the productions of every rule that uses it.
const WORD_RULES = {};
for (const k of SURFACE.keywords) WORD_RULES[`_kw_${k.token.toLowerCase()}`] = () => bilingual(k);
for (const w of SURFACE.contextualWords) WORD_RULES[`_ctx_${w.word.toLowerCase()}`] = () => bilingual(w);

/** A reserved word, by the compiler's token name (token_registry.def). */
function kw($, name) {
  const rule = `_kw_${name.toLowerCase()}`;
  if (!WORD_RULES[rule]) throw new Error(`unknown SultanC token ${name}`);
  return $[rule];
}

/** A contextual word: lexed as an identifier by the compiler, matched by spelling. */
function ctx($, name) {
  const rule = `_ctx_${name.toLowerCase()}`;
  if (!WORD_RULES[rule]) throw new Error(`unknown SultanC contextual word ${name}`);
  return $[rule];
}

const PRIMITIVE_TOKENS = [
  'ANY', 'BOOL', 'STRING', 'STR', 'CHAR', 'INT', 'UINT', 'VOID',
  'I8', 'I16', 'I32', 'I64', 'I128', 'U8', 'U16', 'U32', 'U64', 'U128', 'F32', 'F64',
];

// Identifier character classes come from the compiler's identifier policy.
function charClass(ranges, scalars, extra = []) {
  const parts = ranges.map((r) => `${hex(r.start)}-${hex(r.end)}`)
    .concat(scalars.map(hex))
    .concat(extra.map(hex));
  return `[${parts.join('')}]`;
}
const UNDERSCORE = 0x5f;
const ID_START = charClass(POLICY.startRanges, POLICY.startScalars);
const ID_START_LETTER = charClass(POLICY.startRanges, POLICY.startScalars.filter((c) => c !== UNDERSCORE));
const ID_REST = charClass(
  POLICY.startRanges.concat(POLICY.restRanges),
  POLICY.startScalars.concat(POLICY.restScalars),
  POLICY.ignoredCodepoints,
);
const ID_REST_NO_DIGIT = charClass(
  POLICY.startRanges.concat(POLICY.restRanges.filter((r) => r.start !== 0x30)),
  POLICY.startScalars.concat(POLICY.restScalars),
  POLICY.ignoredCodepoints,
);

// Binary operator precedence: compiler/sultanc_parse/src/parser/precedence.sn.
const PREC = {
  // A closure's body, a `comptime` or `box` operand and a branch's value take
  // every operator that follows.
  greedy: -1,
  or: 1,
  and: 2,
  bit_or: 3,
  bit_xor: 4,
  bit_and: 5,
  equality: 6,
  compare: 7,
  shift: 8,
  additive: 9,
  multiplicative: 10,
  unary: 11,
  cast: 12,
  try: 13,
  postfix: 14,
};

const BINARY = [
  ['||', PREC.or],
  ['&&', PREC.and],
  ['|', PREC.bit_or],
  ['^', PREC.bit_xor],
  ['&', PREC.bit_and],
  ['==', PREC.equality], ['!=', PREC.equality],
  ['<', PREC.compare], ['<=', PREC.compare], ['>', PREC.compare], ['>=', PREC.compare],
  ['<<', PREC.shift], ['>>', PREC.shift], ['>>>', PREC.shift],
  ['+', PREC.additive], ['-', PREC.additive],
  ['*', PREC.multiplicative], ['/', PREC.multiplicative], ['%', PREC.multiplicative],
];

const binary = (operators, operand) => choice(...operators.map(([op, p]) => prec.left(p, seq(
  field('left', operand),
  field('operator', op),
  field('right', operand),
))));

// The comma: `,` or the Arabic comma `،` (U+060C), the same token
// (COMMA_OPERATOR) in the compiler's registry; `?` and `؟` likewise.
const comma = () => choice(',', '،');
const question = () => choice('?', '؟');
const commaSep = (rule) => optional(commaSep1(rule));
const commaSep1 = (rule) => seq(rule, repeat(seq(comma(), rule)), optional(comma()));
const list1 = (rule) => seq(rule, repeat(seq(comma(), rule)));

const modifiers = ($) => repeat(choice($.attribute, $.visibility));
const text = ($) => choice($.string, $.raw_string);

// The tokens a macro's rules and arguments are made of, brackets apart
// (parser/macros.sn: any balanced tokens). `$` is its own case.
const PUNCTUATION = [...new Set(SURFACE.operators)]
  .filter((op) => !['(', ')', '[', ']', '{', '}', '$'].includes(op))
  .concat(['..', '..=']);
const KEYWORD_TOKENS = SURFACE.keywords.map((k) => k.token).filter((t) => !PRIMITIVE_TOKENS.includes(t) && t !== 'LIT_UNDEF');

const plainStatements = ($) => [
  $.let_statement,
  $.return_statement,
  $.while_statement,
  $.for_statement,
  $.for_in_statement,
  $.break_statement,
  $.continue_statement,
  $.if_statement,
  $.match_statement,
  $.unsafe_statement,
  $.comptime_statement,
  $.assignment_statement,
  $.expression_statement,
];

module.exports = grammar({
  name: 'sultanc',

  word: ($) => $.identifier,

  externals: ($) => [$.raw_string],

  extras: ($) => [
    /[ \t\r\n]/,
    // Unicode separators the compiler's lexer skips
    // (compiler/sultanc_lexer/src/lexer.sn): NBSP, U+2000-200A, LRM/RLM, ALM,
    // line/paragraph separators, NNBSP, MMSP, ideographic space and the
    // byte-order mark. src/scanner.c skips the same ones.
    new RegExp('[\\u00a0\\u2000-\\u200a\\u200e\\u200f\\u061c\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]'),
    $.comment,
  ],

  supertypes: ($) => [$._item, $._statement, $._expression, $._operand, $._type, $._pattern],

  conflicts: ($) => [
    // `f<T>(x)` against `a < b`: the compiler tries type arguments first
    // and backtracks (parser/expressions.sn جرب_حجج_نوع_صريحة).
    [$._operand, $.generic_function],
  ],

  rules: {
    source_file: ($) => repeat($._item),

    _item: ($) => choice(
      $.import_declaration,
      $.from_import_declaration,
      $.module_declaration,
      $.alias_declaration,
      $.function_declaration,
      $.type_declaration,
      $.struct_declaration,
      $.enum_declaration,
      $.trait_declaration,
      $.impl_declaration,
      $.const_declaration,
      $.macro_declaration,
      $.macro_item,
    ),

    // ── Attributes and visibility ─────────────────────────────────────────
    // `@name(...)` / `@@name(...)` (parser/expressions.sn حلل_سمة_تصريح).
    attribute: ($) => prec.right(seq(
      '@',
      optional(field('on_definition', '@')),
      field('path', $.path),
      optional(field('arguments', $.attribute_arguments)),
    )),

    attribute_arguments: ($) => seq('(', commaSep($._attribute_argument), ')'),

    // An argument is `name: value`, a fixed-width number type (`repr(u8)`) or
    // an expression; a `cfg` predicate adds `name = "text"` and `any(...)`
    // (parser/configuration_predicates.sn).
    _attribute_argument: ($) => choice(
      $._expression,
      $.named_argument,
      $.configuration_option,
      alias($._attribute_call, $.call_expression),
      $.primitive_type,
    ),

    configuration_option: ($) => seq(field('name', $.identifier), '=', field('value', text($))),

    // `any(unix, not(target_os = "none"))`, `align(8)`
    _attribute_call: ($) => prec(1, seq(
      field('function', choice($.identifier, alias(kw($, 'ANY'), $.identifier))),
      field('arguments', alias($.attribute_arguments, $.arguments)),
    )),

    // `public`, or the older `@public`.
    visibility: ($) => seq(optional('@'), kw($, 'PUBLIC')),

    // ── Imports ───────────────────────────────────────────────────────────
    // `import a.b [as c];`, `import "header.h" [as c] [link "z", "m"];`
    import_declaration: ($) => seq(
      modifiers($),
      kw($, 'IMPORT'),
      field('module', choice($.string, $.raw_string, $.path)),
      optional(seq(kw($, 'AS'), field('alias', $.identifier))),
      optional(field('link', $.link_clause)),
      ';',
    ),

    link_clause: ($) => seq(ctx($, 'LINK'), list1(text($))),

    from_import_declaration: ($) => prec.right(seq(
      modifiers($),
      kw($, 'FROM'),
      field('module', $.path),
      kw($, 'IMPORT'),
      list1(seq(field('name', $.identifier), optional(seq(kw($, 'AS'), field('alias', $.identifier))))),
      optional(';'),
    )),

    // `module NAME { ar: س, en: x };` gives a child module its spellings;
    // `module NAME = LIBRARY.path;` (spellings optional) re-exports another
    // library's module (parser/declarations.sn تخط_تصريح_وحدة).
    module_declaration: ($) => seq(
      modifiers($),
      kw($, 'MODULE'),
      field('name', $.identifier),
      optional(seq('=', field('target', $.module_path))),
      optional(field('spellings', $.module_spellings)),
      ';',
    ),

    module_path: ($) => seq($.identifier, repeat(seq('.', $.identifier))),

    module_spellings: ($) => seq('{', commaSep($.module_spelling), '}'),

    module_spelling: ($) => seq(
      field('language', $.identifier),
      ':',
      field('spelling', $.identifier),
    ),

    alias_declaration: ($) => seq(
      modifiers($),
      kw($, 'ALIAS'),
      // `alias colour.dark = colour.red;` names a constructor alias.
      field('name', $.path),
      '=',
      field('target', $.path),
      ';',
    ),

    // ── Functions ─────────────────────────────────────────────────────────
    function_declaration: ($) => seq(
      modifiers($),
      optional(seq(
        field('extern', kw($, 'EXTERN')),
        optional(field('library', text($))),
      )),
      $._signature,
      choice(
        field('body', $.block),
        seq(optional(seq('=', field('link_name', text($)))), ';'),
      ),
    ),

    // `def NAME<T> alias other, third (a: T): U where T: Bound`
    _signature: ($) => seq(
      kw($, 'FUNCTION_DEF'),
      field('name', $.identifier),
      optional(field('type_parameters', $.type_parameters)),
      optional(seq(kw($, 'ALIAS'), list1(field('alias', $.identifier)))),
      field('parameters', $.parameters),
      ':',
      field('result', $._type),
      optional($.where_clause),
    ),

    // `<'a, T, U: Ord + Eq, Rhs = Self>`: lifetimes, then type parameters
    // with bounds and defaults (parser/declarations.sn).
    type_parameters: ($) => seq('<', commaSep1(choice($.lifetime, $.type_parameter)), '>'),

    type_parameter: ($) => seq(
      field('name', $.identifier),
      optional(seq(':', field('bounds', $.trait_bounds))),
      optional(seq('=', field('default', $._type))),
    ),

    // `where T: B + C, I.Item: D` (`حيث`), before a body or `;`.
    where_clause: ($) => seq(ctx($, 'WHERE'), commaSep1($.where_predicate)),

    where_predicate: ($) => seq(field('type', $._type), ':', field('bounds', $.trait_bounds)),

    trait_bounds: ($) => prec.right(seq($._bound, repeat(seq('+', $._bound)))),

    // `Name<A, Item = T>`, `Fn(A): R`, `?Sized` (parser/types.sn).
    _bound: ($) => choice($.named_type, $.call_trait_type, $.relaxed_bound),

    relaxed_bound: ($) => seq(question(), $.named_type),

    call_trait_type: ($) => prec.right(seq(
      field('name', $.path),
      '(',
      commaSep($._type),
      ')',
      ':',
      field('result', $._type),
    )),

    parameters: ($) => seq('(', commaSep($.parameter), ')'),

    // `القالب: نص, الوسائط: متجه قيمة_تنسيق = []`: a default argument;
    // `width alias عرض: int`: another spelling of the name.
    parameter: ($) => seq(
      repeat($.attribute),
      optional(field('comptime', kw($, 'COMPTIME'))),
      field('name', $.identifier),
      repeat(seq(kw($, 'ALIAS'), field('alias', $.identifier))),
      ':',
      field('type', $._type),
      optional(seq('=', field('default', $._value))),
    ),

    // ── Types ─────────────────────────────────────────────────────────────
    // `type NAME = TYPE;`: an alias, or `= opaque`. Records and enums have
    // their own declarations.
    type_declaration: ($) => seq(
      modifiers($),
      kw($, 'TYPE'),
      field('name', $.identifier),
      optional(field('type_parameters', $.type_parameters)),
      '=',
      field('value', choice($._type, $.opaque_type)),
      ';',
    ),

    opaque_type: ($) => ctx($, 'OPAQUE'),

    // `struct NAME<T> { field: T, ... }` (`بنية`)
    struct_declaration: ($) => seq(
      modifiers($),
      kw($, 'STRUCT'),
      field('name', $.identifier),
      optional(field('type_parameters', $.type_parameters)),
      field('body', $.record_type),
    ),

    record_type: ($) => seq('{', repeat(seq($.field_declaration, optional(comma()))), '}'),

    field_declaration: ($) => seq(
      repeat($.attribute),
      field('name', $.identifier),
      ':',
      field('type', $._type),
    ),

    // `enum NAME<T> { A, B of T, }` (`تعداد`)
    enum_declaration: ($) => seq(
      modifiers($),
      kw($, 'ENUM'),
      field('name', $.identifier),
      optional(field('type_parameters', $.type_parameters)),
      field('body', $.enum_type),
    ),

    enum_type: ($) => seq('{', commaSep($.enum_variant), '}'),

    enum_variant: ($) => seq(
      repeat($.attribute),
      field('name', $.identifier),
      optional(seq(
        kw($, 'OF'),
        field('payload', choice(alias(prec(1, seq('(', commaSep1($._type), ')')), $.payload_list), $._type)),
      )),
    ),

    // `[unsafe] [auto] trait NAME<T>: Super + Other where T: B { members }`
    trait_declaration: ($) => seq(
      modifiers($),
      optional(field('unsafe', kw($, 'UNSAFE'))),
      optional(field('auto', ctx($, 'AUTO'))),
      kw($, 'TRAIT'),
      field('name', $.identifier),
      optional(field('type_parameters', $.type_parameters)),
      optional(seq(':', field('supertraits', $.trait_bounds))),
      optional($.where_clause),
      field('body', $.trait_body),
    ),

    trait_body: ($) => seq('{', repeat(choice($.associated_type, $.method_declaration)), '}'),

    // `impl<T> TRAIT for TYPE where T: B { members }` or `impl TYPE { methods }`
    impl_declaration: ($) => seq(
      modifiers($),
      optional(field('unsafe', kw($, 'UNSAFE'))),
      kw($, 'IMPL'),
      optional(field('type_parameters', $.type_parameters)),
      optional(seq(field('trait', $.named_type), kw($, 'FOR'))),
      field('type', $._type),
      optional($.where_clause),
      field('body', $.impl_body),
    ),

    impl_body: ($) => seq('{', repeat(choice($.associated_type, $.method_declaration)), '}'),

    // `type Item;` / `type Item: Bound;` in a trait, `type Item = T;` in an impl.
    associated_type: ($) => seq(
      modifiers($),
      kw($, 'TYPE'),
      field('name', $.identifier),
      optional(seq(':', field('bounds', $.trait_bounds))),
      optional(seq('=', field('value', $._type))),
      ';',
    ),

    // A trait's or an impl's method: a body, or `;` in a trait.
    method_declaration: ($) => seq(modifiers($), $._signature, choice(field('body', $.block), ';')),

    // `let NAME: T = value;`, `extern let NAME: T = "symbol";`
    const_declaration: ($) => seq(
      modifiers($),
      optional(field('extern', kw($, 'EXTERN'))),
      kw($, 'LET'),
      field('name', $.identifier),
      ':',
      field('type', $._type),
      '=',
      field('value', $._value),
      ';',
    ),

    _type: ($) => choice(
      $.primitive_type,
      $.named_type,
      $.function_type,
      $.tuple_type,
      $.mutable_type,
      $.box_type,
      $.reference_type,
      $.pointer_type,
      $.slice_type,
      $.vector_type,
      $.option_type,
      $.result_type,
      $.dyn_type,
      $.simd_type,
      $.macro_invocation,
    ),

    // `dyn Trait<A, Item = T> + Send` (`ديناميكي`).
    dyn_type: ($) => prec.right(seq(kw($, 'DYN'), $.trait_bounds)),

    primitive_type: ($) => choice(...PRIMITIVE_TOKENS.map((t) => kw($, t))),

    named_type: ($) => prec.right(seq(
      field('name', $.path),
      optional(field('arguments', $.type_arguments)),
    )),

    // `>>` never closes two lists: inside type arguments only `>` is valid,
    // so the context-aware lexer splits `<a<b>>` as the compiler does.
    type_arguments: ($) => seq('<', commaSep(choice($.lifetime, $._type, $.type_binding)), '>'),

    // `Item = T`: an associated type of the trait before it.
    type_binding: ($) => seq(field('name', $.identifier), '=', field('type', $._type)),

    // `simd<T, 4>` (`حزمة`): the lane type and the number of lanes.
    simd_type: ($) => prec(1, seq(
      alias(ctx($, 'SIMD'), $.type_constructor),
      '<',
      field('lane', $._type),
      comma(),
      field('count', $.integer),
      '>',
    )),

    // `fn(A, B): R + Send`: a closure type may carry trait bounds.
    function_type: ($) => prec.right(seq(
      kw($, 'FUNCTION_TYPE'),
      '(',
      commaSep($._type),
      ')',
      ':',
      field('result', $._type),
      repeat(seq('+', field('bound', $.named_type))),
    )),

    tuple_type: ($) => seq('(', commaSep($._type), ')'),

    mutable_type: ($) => prec.right(seq(kw($, 'MUTABLE'), $._type)),
    box_type: ($) => prec.right(seq(kw($, 'BOX_OPERATOR'), $._type)),
    reference_type: ($) => prec.right(seq('&', optional($.lifetime), $._type)),
    pointer_type: ($) => prec.right(seq('*', $._type)),
    slice_type: ($) => prec.right(choice(seq(kw($, 'SLICE_OPERATOR'), $._type), seq('[', ']', $._type))),

    // Contextual type constructors (tools/generate/registry/type_registry.def).
    vector_type: ($) => prec.right(seq(alias(ctx($, 'VECTOR'), $.type_constructor), $._type)),
    option_type: ($) => prec.right(seq(alias(ctx($, 'OPTION'), $.type_constructor), $._type)),
    result_type: ($) => prec.right(seq(alias(ctx($, 'RESULT'), $.type_constructor), $._type, comma(), $._type)),

    // ── Statements ────────────────────────────────────────────────────────
    // The trailing expression without `;` only occurs in `comptime { ... }`
    // value blocks; allowing it in every block keeps typing errors local.
    block: ($) => prec(1, seq('{', repeat($._statement), optional(field('value', $._value)), '}')),

    _statement: ($) => choice(...plainStatements($), $.attributed_statement),

    // `@@allow(...)` / `@@cfg(...)` before a statement.
    attributed_statement: ($) => seq(repeat1($.attribute), choice(...plainStatements($))),

    // `let name: T = v;`, `let (a, (b, _)): (T, (U, V)) = v;`
    let_statement: ($) => seq(
      kw($, 'LET'),
      field('name', choice($.identifier, $.tuple_pattern)),
      ':',
      field('type', $._type),
      optional(seq('=', field('value', $._value))),
      ';',
    ),

    return_statement: ($) => seq(kw($, 'RETURN'), optional(field('value', $._value)), ';'),

    while_statement: ($) => seq(
      kw($, 'WHILE'),
      '(',
      field('condition', $._expression),
      ')',
      field('body', $.block),
      optional(';'),
    ),

    for_statement: ($) => seq(
      kw($, 'FOR'),
      '(',
      field('initializer', $.let_statement),
      field('condition', $._expression),
      ';',
      field('update', $.assignment),
      ')',
      field('body', $.block),
      optional(';'),
    ),

    // `for pattern in values { ... }` (`لكل س في م`)
    for_in_statement: ($) => seq(
      kw($, 'FOR'),
      field('pattern', $._pattern),
      ctx($, 'IN'),
      field('value', $._value),
      field('body', $.block),
      optional(';'),
    ),

    break_statement: ($) => seq(kw($, 'BREAK'), ';'),
    continue_statement: ($) => seq(kw($, 'CONTINUE'), ';'),

    if_statement: ($) => prec.right(1, seq($._if, optional(';'))),

    _if: ($) => prec.right(1, seq(
      kw($, 'IF'),
      '(',
      field('condition', $._expression),
      ')',
      field('consequence', $.block),
      optional(field('alternative', $.else_clause)),
    )),

    else_clause: ($) => prec(1, seq(kw($, 'ELSE'), choice($.block, alias($._if, $.if_statement)))),

    // At the start of a statement `match` is the statement, elsewhere the
    // expression; both have the same arms.
    match_statement: ($) => prec.right(1, seq($._match, optional(';'))),

    match_expression: ($) => prec.right($._match),

    _match: ($) => prec.right(seq(
      kw($, 'MATCH'),
      field('value', $._value),
      kw($, 'WITH'),
      repeat1($.match_arm),
    )),

    // A bare value ends at the `|` of the next arm (parser/statements.sn).
    match_arm: ($) => prec.right(PREC.greedy, seq(
      '|',
      repeat($.attribute),
      field('pattern', $._pattern),
      optional(field('guard', $.guard)),
      '->',
      field('body', $._branch),
    )),

    guard: ($) => seq(kw($, 'IF'), field('condition', $._expression)),

    unsafe_statement: ($) => seq(kw($, 'UNSAFE'), $.block, optional(';')),

    comptime_statement: ($) => prec(1, seq(kw($, 'COMPTIME'), $.block, optional(';'))),

    assignment: ($) => seq(field('left', $._operand), ':=', field('right', $._value)),

    assignment_statement: ($) => seq($.assignment, ';'),

    // A macro call may stand alone when it is braced (`name!{ ... }`).
    expression_statement: ($) => choice(seq($._value, ';'), prec(1, $.macro_invocation)),

    // ── Patterns ──────────────────────────────────────────────────────────
    _pattern: ($) => choice(
      $.wildcard_pattern,
      $.literal_pattern,
      $.or_pattern,
      $.as_pattern,
      $.range_pattern,
      $.constructor_pattern,
      $.record_pattern,
      $.tuple_pattern,
      $.vector_pattern,
      $.binding_pattern,
      $.macro_invocation,
    ),

    wildcard_pattern: (_) => '_',

    literal_pattern: ($) => choice(
      $._range_bound,
      $.boolean,
      $.string,
      $.raw_string,
    ),

    or_pattern: ($) => prec.left(2, seq($._pattern, '|', $._pattern)),

    // `A | B as whole`: the name stands for all the alternatives.
    as_pattern: ($) => prec.left(1, seq(
      field('pattern', $._pattern),
      kw($, 'AS'),
      field('name', $.binding_pattern),
    )),

    // `1..10`, `'a'..='z'`, `100..`, `..0`, `..=0`
    range_pattern: ($) => prec.right(choice(
      seq(field('low', $._range_bound), choice('..', '..='), optional(field('high', $._range_bound))),
      seq(choice('..', '..='), field('high', $._range_bound)),
    )),

    _range_bound: ($) => choice($.integer, seq('-', $.integer), $.character),

    // `Type.Constructor(p)`, and the bare constructors of option and result.
    constructor_pattern: ($) => prec.right(choice(
      seq(
        field('type', $.identifier),
        '.',
        field('constructor', $.identifier),
        optional($._payload_patterns),
      ),
      seq(field('constructor', alias(ctx($, 'NONE'), $.identifier)), optional($._payload_patterns)),
      seq(
        field('constructor', alias(choice(ctx($, 'SOME'), ctx($, 'OK'), ctx($, 'ERR')), $.identifier)),
        $._payload_patterns,
      ),
    )),

    _payload_patterns: ($) => seq('(', commaSep($._pattern), ')'),

    record_pattern: ($) => seq('{', commaSep($.field_pattern), '}'),

    // `{ width, height: h }`: a field written alone binds its own name.
    field_pattern: ($) => seq(field('name', $.identifier), optional(seq(':', field('pattern', $._pattern)))),

    tuple_pattern: ($) => seq('(', commaSep($._pattern), ')'),

    // `[first, rest tail]`, `[rest _, last]`
    vector_pattern: ($) => seq('[', commaSep(choice($._pattern, $.rest_pattern)), ']'),

    rest_pattern: ($) => seq(ctx($, 'REST'), choice($.binding_pattern, $.wildcard_pattern)),

    // The words that start another pattern are names when nothing of it
    // follows (`[rest]`, `some`).
    binding_pattern: ($) => choice(
      $.identifier,
      alias(choice(ctx($, 'REST'), ctx($, 'SOME'), ctx($, 'OK'), ctx($, 'ERR')), $.identifier),
    ),

    // ── Expressions ───────────────────────────────────────────────────────
    // An expression, or a range: a range binds looser than `||`, so it is
    // never an operand (parser/expressions.sn حلل_تعبيرا).
    _value: ($) => prec.right(choice($._expression, $.range_expression)),

    // `a..b`, `a..=b`, `a..`, `..b`, `..=b`, `..`. An open range before `{`
    // ends there: `for i in 0.. { ... }`.
    range_expression: ($) => choice(
      prec(1, seq(field('start', $._expression), '..')),
      seq(field('start', $._expression), choice('..', '..='), field('end', $._expression)),
      seq(choice('..', '..='), field('end', $._expression)),
      prec(1, '..'),
    ),

    _expression: ($) => choice($._operand, $.binary_expression),

    // What an operator, a suffix or `as` applies to.
    _operand: ($) => choice(
      $.identifier,
      alias($._contextual_name, $.identifier),
      $.integer,
      $.float,
      $.character,
      $.boolean,
      $.undefined,
      $.string,
      $.raw_string,
      $.parenthesized_expression,
      $.tuple_expression,
      $.box_expression,
      $.vector_expression,
      $.record_expression,
      $.field_expression,
      $.projection_expression,
      $.index_expression,
      $.generic_function,
      $.call_expression,
      $.try_expression,
      $.cast_expression,
      $.unary_expression,
      $.closure_expression,
      $.comptime_expression,
      $.match_expression,
      $.if_expression,
      $.macro_invocation,
      $.quote_expression,
    ),

    _contextual_name: ($) => choice(ctx($, 'QUOTE'), ctx($, 'MOVE')),

    parenthesized_expression: ($) => seq('(', $._value, ')'),

    // `()`, `(a, b)`
    tuple_expression: ($) => choice(
      seq('(', ')'),
      seq('(', $._element, comma(), commaSep($._element), ')'),
    ),

    // An element of a list, which may carry attributes (`@@cfg(...)`).
    _element: ($) => choice($._value, $.attributed_expression),

    attributed_expression: ($) => seq(repeat1($.attribute), $._value),

    box_expression: ($) => prec.right(PREC.greedy, seq(kw($, 'BOX_OPERATOR'), $._expression)),

    vector_expression: ($) => seq('[', commaSep($._element), ']'),

    record_expression: ($) => seq('{', commaSep($.field_initializer), '}'),

    field_initializer: ($) => seq(
      repeat($.attribute),
      field('name', $.identifier),
      ':',
      field('value', $._value),
    ),

    field_expression: ($) => prec(PREC.postfix, seq(
      field('value', $._operand),
      '.',
      field('field', $.identifier),
    )),

    // `value.(index)`
    projection_expression: ($) => prec(PREC.postfix, seq(
      field('value', $._operand),
      '.',
      '(',
      field('index', $._expression),
      ')',
    )),

    // `v[i]`, and a slice `v[a..b]`
    index_expression: ($) => prec(PREC.postfix, seq(
      field('value', $._operand),
      '[',
      field('index', $._value),
      ']',
    )),

    call_expression: ($) => prec(PREC.postfix, seq(
      field('function', $._operand),
      field('arguments', $.arguments),
    )),

    // `f<T>`: called, or as a value.
    generic_function: ($) => prec.dynamic(1, seq(
      field('function', choice($.identifier, $.field_expression)),
      field('type_arguments', $.type_arguments),
    )),

    arguments: ($) => seq('(', commaSep(choice($._element, $.named_argument)), ')'),

    named_argument: ($) => seq(field('name', $.identifier), ':', field('value', $._element)),

    try_expression: ($) => prec(PREC.try, seq($._operand, question())),

    cast_expression: ($) => prec.left(PREC.cast, seq(
      field('value', $._operand),
      kw($, 'AS'),
      field('type', $._type),
    )),

    unary_expression: ($) => prec(PREC.unary, choice(
      seq(field('operator', choice('!', '~', '-', '*')), field('operand', $._operand)),
      seq(field('operator', '&'), optional(kw($, 'MUTABLE')), field('operand', $._operand)),
    )),

    binary_expression: ($) => binary(BINARY, $._expression),

    // `[move] fn(a: T): U -> value`
    closure_expression: ($) => prec.right(PREC.greedy, seq(
      optional(field('move', ctx($, 'MOVE'))),
      kw($, 'FUNCTION_TYPE'),
      field('parameters', $.closure_parameters),
      ':',
      field('result', $._type),
      '->',
      field('body', $._value),
    )),

    closure_parameters: ($) => seq('(', commaSep($.closure_parameter), ')'),

    closure_parameter: ($) => seq(field('name', $.identifier), ':', field('type', $._type)),

    comptime_expression: ($) => prec.right(PREC.greedy, seq(
      kw($, 'COMPTIME'),
      choice($.block, $._expression),
    )),

    // `if (c) a else b` as a value: `else` is required.
    if_expression: ($) => prec.right(PREC.greedy, seq(
      kw($, 'IF'),
      '(',
      field('condition', $._expression),
      ')',
      field('consequence', $._branch),
      kw($, 'ELSE'),
      field('alternative', $._branch),
    )),

    // The value of a match arm or of an `if`: a block, or an expression with
    // no `|` outside brackets, which starts the next arm.
    _branch: ($) => choice($.block, $._branch_expression),

    _branch_expression: ($) => choice(
      $._operand,
      alias($._branch_binary_expression, $.binary_expression),
    ),

    _branch_binary_expression: ($) => binary(BINARY.filter(([op]) => op !== '|'), $._branch_expression),

    // ── Macros (parser/macros.sn) ─────────────────────────────────────────
    // `macro NAME { (pattern) -> { expansion }; ... }`
    macro_declaration: ($) => seq(
      modifiers($),
      ctx($, 'MACRO'),
      field('name', $.identifier),
      '{',
      repeat1(seq($.macro_rule, optional(';'))),
      '}',
    ),

    macro_rule: ($) => seq(
      field('pattern', $.token_tree_pattern),
      '->',
      field('expansion', $.token_tree),
    ),

    macro_item: ($) => seq(modifiers($), $.macro_invocation, optional(';')),

    // `name!(...)`, `name![...]`, `name!{...}`
    macro_invocation: ($) => prec(PREC.postfix, seq(
      field('macro', $.identifier),
      '!',
      field('arguments', $.token_tree),
    )),

    quote_expression: ($) => prec(PREC.postfix, seq(
      ctx($, 'QUOTE'),
      field('template', alias($._braced_tokens, $.token_tree)),
    )),

    token_tree_pattern: ($) => choice(
      seq('(', repeat($._token_pattern), ')'),
      seq('[', repeat($._token_pattern), ']'),
      seq('{', repeat($._token_pattern), '}'),
    ),

    _token_pattern: ($) => choice(
      $._token,
      $.token_tree_pattern,
      $.fragment_pattern,
      alias($.token_repetition_pattern, $.token_repetition),
    ),

    // `$name: expr`
    fragment_pattern: ($) => seq($.metavariable, ':', field('kind', $.fragment_kind)),

    fragment_kind: (_) => choice(...SURFACE.fragmentKinds.map(bilingual)),

    // `$( ... ),*`: the separator is optional, the count is not.
    token_repetition_pattern: ($) => seq(
      '$',
      '(',
      repeat($._token_pattern),
      ')',
      optional(field('separator', choice(
        ...PUNCTUATION.filter((op) => !['*', '+', '?', '؟'].includes(op)),
        $.identifier,
      ))),
      field('count', choice('*', '+', question())),
    ),

    token_tree: ($) => choice(
      $._braced_tokens,
      seq('(', repeat($._token_or_tree), ')'),
      seq('[', repeat($._token_or_tree), ']'),
    ),

    _braced_tokens: ($) => seq('{', repeat($._token_or_tree), '}'),

    _token_or_tree: ($) => choice(
      $._token,
      $.token_tree,
      $.metavariable,
      // `$( ... )`, an expansion's repetition or a quote's value: what
      // follows it (`,*`) are tokens like the others.
      alias($._token_group, $.token_repetition),
    ),

    _token_group: ($) => seq('$', '(', repeat($._token_or_tree), ')'),

    metavariable: ($) => seq('$', $.identifier),

    _token: ($) => choice(
      $.identifier,
      $.lifetime,
      $.integer,
      $.float,
      $.character,
      $.string,
      $.raw_string,
      $.boolean,
      $.undefined,
      $.primitive_type,
      '_',
      ...KEYWORD_TOKENS.map((t) => kw($, t)),
      ...PUNCTUATION,
    ),

    // ── Names ─────────────────────────────────────────────────────────────
    // `simd` / `حزمة` without `<` is a name like any other.
    path: ($) => prec.right(seq(
      choice($.identifier, alias(ctx($, 'SIMD'), $.identifier)),
      repeat(seq('.', $.identifier)),
    )),

    // `_5` is a reserved token of the lexer, not a name.
    identifier: (_) => token(choice(
      new RegExp(`${ID_START_LETTER}${ID_REST}*`, 'u'),
      new RegExp(`_(${ID_REST_NO_DIGIT}${ID_REST}*)?`, 'u'),
    )),

    // `'a`, `'حياة`, `'_`, `'static`
    lifetime: (_) => token(new RegExp(`'${ID_START}${ID_REST}*`, 'u')),

    // ── Literals (compiler/sultanc_lexer/src/{numbers,text}.sn) ───────────
    integer: (_) => token(choice(
      /0b[01](_?[01])*/,
      /0x[0-9a-fA-F](_?[0-9a-fA-F])*/,
      /[0-9](_?[0-9])*/,
    )),

    float: (_) => token(choice(
      /[0-9](_?[0-9])*\.[0-9](_?[0-9])*([eE][+-]?[0-9](_?[0-9])*)?/,
      /[0-9](_?[0-9])*[eE][+-]?[0-9](_?[0-9])*/,
    )),

    boolean: (_) => choice(...SURFACE.booleanLiterals.map(bilingual)),

    undefined: ($) => kw($, 'LIT_UNDEF'),

    // A plain character is one token, so that `'a'` is longer than the
    // lifetime `'a`.
    character: ($) => choice(
      token(/'[^'\\\r\n]'/),
      seq("'", alias($._character_escape, $.escape_sequence), token.immediate("'")),
    ),

    string: ($) => seq(
      '"',
      repeat(choice(token.immediate(prec(1, /[^"\\\r\n]+/)), $.escape_sequence)),
      token.immediate('"'),
    ),

    escape_sequence: (_) => token.immediate(/\\([nrt\\"]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})/),
    _character_escape: (_) => token.immediate(/\\([nrt\\']|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})/),

    comment: (_) => token(seq('//', /[^\r\n]*/)),

    ...WORD_RULES,
  },
});
