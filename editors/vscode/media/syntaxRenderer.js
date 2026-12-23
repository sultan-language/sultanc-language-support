'use strict';

/**
 * SultanC presentation lexer.
 *
 * Presentation only: the compiler-generated syntax surface remains the owner of
 * SultanC spellings and identifier policy. The renderer never inserts bidi
 * control characters into source text and never rewrites document bytes.
 */
(function expose(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.SultanCSyntaxRenderer = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
    function escapeHtml(text) {
        return text.replace(/[&<>]/g, (char) => {
            if (char === '&') return '&amp;';
            if (char === '<') return '&lt;';
            return '&gt;';
        });
    }

    function className(kind) {
        return `syntax-${kind}`;
    }

    function span(kind, text) {
        return `<span class="${className(kind)}">${escapeHtml(text)}</span>`;
    }

    function technicalAtom(kind, text, extraClass = '') {
        const suffix = extraClass ? ` ${extraClass}` : '';
        return `<bdi class="${className(kind)} syntax-technical${suffix}" dir="ltr">${escapeHtml(text)}</bdi>`;
    }


    function isLatinOnlyIdentifier(text) {
        const hasLatin = /[A-Za-z]/.test(text);
        const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u.test(text);
        return hasLatin && !hasArabic;
    }

    function identifierAtom(kind, text, isolateLatin) {
        const classes = kind ? `${className(kind)} syntax-ltr-identifier` : 'syntax-ltr-identifier';
        if (!isLatinOnlyIdentifier(text) || !isolateLatin) {
            return kind ? span(kind, text) : escapeHtml(text);
        }
        return `<bdi class="${classes}" dir="ltr">${escapeHtml(text)}</bdi>`;
    }

    const LRM = '\u200E';
    const RLM = '\u200F';

    function firstStrongDirection(line) {
        for (const char of line) {
            const value = char.codePointAt(0);
            if (value === 0x200F) return 'rtl';
            if (value === 0x200E) return 'ltr';
            if ((value >= 0x0600 && value <= 0x06FF) ||
                (value >= 0x0750 && value <= 0x077F) ||
                (value >= 0x08A0 && value <= 0x08FF)) return 'rtl';
            if ((value >= 0x41 && value <= 0x5A) || (value >= 0x61 && value <= 0x7A)) return 'ltr';
        }
        return null;
    }

    // ---- Literals ----------------------------------------------------------
    // Where the comment, string or character that starts at `index` ends, or
    // `index` when none starts there (compiler/sultanc_lexer/src/text.sn).

    /** `«...»`: raw, over any number of lines, with nested pairs. */
    function rawStringEnd(text, index, depth = 0) {
        let level = depth;
        let end = index;
        while (end < text.length) {
            if (text[end] === '«') level += 1;
            else if (text[end] === '»') level -= 1;
            end += 1;
            if (level === 0) break;
        }
        return { end, depth: level };
    }

    /** `"..."`: ends on its line, `\\` escapes the next character. */
    function quotedStringEnd(text, index) {
        let end = index + 1;
        while (end < text.length && text[end] !== '\n' && text[end] !== '\r') {
            if (text[end] === '"') return end + 1;
            end += text[end] === '\\' && end + 1 < text.length && text[end + 1] !== '\n' ? 2 : 1;
        }
        return end;
    }

    // One character or one escape between quotes; a quote that starts
    // anything else starts a lifetime (`'a`).
    const characterLiteral = /'(?:\\(?:[nrt\\']|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})|[^\\'\r\n])'/uy;

    function characterEnd(text, index) {
        characterLiteral.lastIndex = index;
        return characterLiteral.test(text) ? characterLiteral.lastIndex : index;
    }

    function literalEnd(text, index) {
        if (text.startsWith('//', index)) {
            const newline = text.indexOf('\n', index);
            return newline < 0 ? text.length : newline;
        }
        if (text[index] === '«') return rawStringEnd(text, index).end;
        if (text[index] === '"') return quotedStringEnd(text, index);
        if (text[index] === "'") return characterEnd(text, index);
        return index;
    }

    /** The brackets of one line; `depth` is that of the raw string it starts in. */
    function structuralDelimiters(line, depth) {
        const delimiters = [];
        let index = 0;
        let level = depth;
        while (index < line.length) {
            if (level > 0 || line[index] === '«') {
                const raw = rawStringEnd(line, index, level);
                index = raw.end;
                level = raw.depth;
                continue;
            }
            const end = literalEnd(line, index);
            if (end > index) {
                index = end;
                continue;
            }
            if ('{}[]()'.includes(line[index])) delimiters.push(line[index]);
            index += 1;
        }
        return { delimiters, depth: level };
    }

    function matchingOpen(close) {
        if (close === '}') return '{';
        if (close === ']') return '[';
        if (close === ')') return '(';
        return null;
    }

    /**
     * Build an editor-only presentation buffer. Every physical line gets an
     * invisible first-strong anchor so Chromium cannot treat punctuation-only
     * SultanC lines such as `};` as LTR paragraphs. The anchors live only in
     * the webview buffer and are stripped before any edit reaches VS Code.
     */
    function createPresentationText(text, fallbackDirection = 'ltr', forcedDirection = null) {
        const lines = text.split('\n');
        const rendered = [];
        const stack = [];
        let inherited = fallbackDirection === 'rtl' ? 'rtl' : 'ltr';
        let rawDepth = 0;

        for (const line of lines) {
            const { delimiters, depth } = structuralDelimiters(line, rawDepth);
            rawDepth = depth;
            const strong = firstStrongDirection(line);
            let structuralDirection = null;
            if (!strong && delimiters.length > 0 && matchingOpen(delimiters[0])) {
                const expected = matchingOpen(delimiters[0]);
                for (let index = stack.length - 1; index >= 0; index -= 1) {
                    if (stack[index].open === expected) {
                        structuralDirection = stack[index].direction;
                        break;
                    }
                }
            }

            const direction = forcedDirection || strong || structuralDirection || inherited;
            inherited = direction;
            rendered.push((direction === 'rtl' ? RLM : LRM) + line);

            for (const delimiter of delimiters) {
                if (delimiter === '{' || delimiter === '[' || delimiter === '(') {
                    stack.push({ open: delimiter, direction });
                    continue;
                }
                const expected = matchingOpen(delimiter);
                if (!expected) continue;
                for (let index = stack.length - 1; index >= 0; index -= 1) {
                    if (stack[index].open === expected) {
                        stack.splice(index, 1);
                        break;
                    }
                }
            }
        }

        return rendered.join('\n');
    }

    function stripPresentationMarks(text) {
        return text.replace(/[\u200E\u200F]/gu, '');
    }

    function sourceOffsetFromPresentation(text, presentationOffset) {
        let sourceOffset = 0;
        const limit = Math.max(0, Math.min(presentationOffset, text.length));
        for (let index = 0; index < limit; index += 1) {
            const char = text[index];
            if (char !== LRM && char !== RLM) sourceOffset += 1;
        }
        return sourceOffset;
    }

    function presentationOffsetFromSource(text, sourceOffset) {
        const target = Math.max(0, sourceOffset);
        let sourceCount = 0;
        let index = 0;

        while (index < text.length && sourceCount < target) {
            const char = text[index];
            if (char !== LRM && char !== RLM) sourceCount += 1;
            index += 1;
        }
        while (index < text.length && (text[index] === LRM || text[index] === RLM)) index += 1;
        return index;
    }

    function codePointWidth(value) {
        return value > 0xFFFF ? 2 : 1;
    }

    function inRanges(value, ranges) {
        for (const range of ranges || []) {
            if (value >= range.start && value <= range.end) return true;
        }
        return false;
    }

    function createRenderer(surface) {
        if (!surface || !surface.identifierPolicy) {
            throw new TypeError('SultanC syntax surface is missing identifier policy data.');
        }

        const policy = surface.identifierPolicy;
        const ignoredCodepoints = new Set(policy.ignoredCodepoints || []);
        const operators = [...(surface.operators || [])].sort((a, b) => b.length - a.length);
        const normalizedCodepoints = new Map((policy.normalizedCodepoints || []).map(({ from, to }) => [from, to]));
        const keywordMap = new Map();
        const keywordTokens = new Map();
        const contextualWords = new Map();
        const declarationNames = new Map();
        const pairedGlyphs = new Set(['(', ')', '[', ']', '{', '}']);

        function isIdentifierStart(value) {
            return ignoredCodepoints.has(value) ||
                (policy.startScalars || []).includes(value) ||
                inRanges(value, policy.startRanges);
        }

        function isIdentifierRest(value) {
            return isIdentifierStart(value) ||
                (policy.restScalars || []).includes(value) ||
                inRanges(value, policy.restRanges);
        }

        function canonicalIdentifier(text) {
            let result = '';
            for (const char of text) {
                const value = char.codePointAt(0);
                if (ignoredCodepoints.has(value)) continue;
                result += normalizedCodepoints.has(value) ? String.fromCodePoint(normalizedCodepoints.get(value)) : char;
            }
            return result;
        }

        for (const [group, words] of Object.entries(surface.groups || {})) {
            for (const word of words) keywordMap.set(canonicalIdentifier(word), group);
        }
        for (const [word, kind] of Object.entries(surface.declarationNames || {})) {
            declarationNames.set(canonicalIdentifier(word), kind);
        }

        for (const { token, english, arabic } of surface.keywords || []) {
            for (const word of [english, arabic]) keywordTokens.set(canonicalIdentifier(word), token);
        }
        for (const { word, english, arabic } of surface.contextualWords || []) {
            for (const spelling of [english, arabic]) contextualWords.set(canonicalIdentifier(spelling), word);
        }
        const fragmentKinds = new Set((surface.fragmentKinds || [])
            .flatMap(({ english, arabic }) => [canonicalIdentifier(english), canonicalIdentifier(arabic)]));

        function identifierEnd(text, index) {
            if (index >= text.length || !isIdentifierStart(text.codePointAt(index))) return index;
            let end = index + codePointWidth(text.codePointAt(index));
            while (end < text.length && isIdentifierRest(text.codePointAt(end))) {
                end += codePointWidth(text.codePointAt(end));
            }
            return end;
        }

        function skipSpace(text, index) {
            let end = index;
            while (end < text.length && /[\s\u200E\u200F\u061C]/u.test(text[end])) end += 1;
            return end;
        }

        /** What follows `index`: a name, its keyword token if it is one, or the character there. */
        function following(text, index) {
            const start = skipSpace(text, index);
            const end = identifierEnd(text, start);
            if (end === start) return { character: text[start] || '', start, end };
            const canonical = canonicalIdentifier(text.slice(start, end));
            return { name: canonical, keyword: keywordTokens.get(canonical), start, end, spaced: start > index };
        }

        /**
         * The class of a word the parser gives a meaning only where it stands
         * (`where`, `in`, `option T`, ...), or null where it is a plain name.
         */
        function contextualKind(word, text, end, state) {
            const next = following(text, end);
            const beforeName = next.name !== undefined && !next.keyword;
            switch (word) {
            case 'SELF': return 'self';
            case 'SELF_TYPE': return 'self';
            case 'IN': return state.forPattern ? 'keyword' : null;
            case 'MACRO': return beforeName && following(text, next.end).character === '{' ? 'keyword' : null;
            case 'QUOTE': return next.character === '{' ? 'keyword' : null;
            case 'WHERE': return beforeName ? 'keyword' : null;
            case 'REST': return beforeName ? 'keyword' : null;
            case 'AUTO': return next.keyword === 'TRAIT' ? 'keyword' : null;
            case 'MOVE': return next.keyword === 'FUNCTION_TYPE' ? 'keyword' : null;
            case 'LINK': return next.character === '"' || next.character === '«' ? 'keyword' : null;
            case 'OPAQUE': return state.typeAlias && next.character === ';' ? 'keyword' : null;
            case 'SIMD': return next.character === '<' ? 'typeName' : null;
            case 'OPTION':
            case 'RESULT':
            case 'VECTOR': {
                if (next.character === '.') {
                    const member = contextualWords.get(following(text, next.start + 1).name);
                    return ['NONE', 'SOME', 'OK', 'ERR'].includes(member) ? 'typeName' : null;
                }
                if (next.name !== undefined) {
                    return ['AS', 'WITH', 'IF'].includes(next.keyword) || contextualWords.get(next.name) === 'IN'
                        ? null : 'typeName';
                }
                if (next.start === end) return null;
                return next.character === '(' || /^(?:[&*]\S|\[\])/u.test(text.slice(next.start, next.start + 2))
                    ? 'typeName' : null;
            }
            default: return null;
            }
        }

        function matchNumber(text, index) {
            const source = text.slice(index);
            const match = source.match(/^(?:0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|0b[01](?:_?[01])*|[0-9](?:_?[0-9])*(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?)/);
            return match ? match[0] : '';
        }

        function matchOperator(text, index) {
            for (const operator of operators) {
                if (text.startsWith(operator, index)) return operator;
            }
            return '';
        }

        function shouldIsolateOperator(operator) {
            // Delimiters must follow the physical line direction exactly like
            // the transparent textarea. In RTL Arabic lines the browser may
            // mirror paired brackets/braces; forcing them LTR makes the syntax
            // overlay disagree with the actual editing layer.
            if (pairedGlyphs.has(operator)) return false;

            // Multi-character technical operators must remain internally LTR,
            // and < / > must keep their language meaning instead of Unicode
            // bidi mirroring changing one comparison glyph into the other.
            return operator.length > 1 || operator === '<' || operator === '>';
        }

        // ---- Types -------------------------------------------------------------
        // A name is a type because of where it stands: after `:` in a signature,
        // a `let` or a field, in the header of a trait or an impl, after `as`.
        // A region is such a stretch of source; `brackets` holds those open in it.

        function openRegion(kind) {
            return { kind, brackets: [], value: -1, typed: kind !== 'let', last: '' };
        }

        // Words no type holds: an unfinished region ends at the next of them.
        const starters = new Set(['FUNCTION_DEF', 'LET', 'TYPE', 'STRUCT', 'ENUM', 'TRAIT', 'IMPL', 'IMPORT', 'FROM',
            'MODULE', 'RETURN', 'IF', 'ELSE', 'WHILE', 'MATCH']);

        /** The region of the declaration `token` starts, if it holds types. */
        function regionOf(token, state) {
            switch (token) {
            case 'FUNCTION_DEF': return openRegion('signature');
            case 'FUNCTION_TYPE': return openRegion('closure');
            case 'LET': return openRegion('let');
            case 'STRUCT': return openRegion('fields');
            case 'ENUM': return openRegion('variants');
            case 'TYPE': return openRegion('alias');
            case 'TRAIT':
            case 'IMPL': return openRegion('header');
            case 'AS': return state.importing ? null : openRegion('cast');
            default: return null;
            }
        }

        /** The region after `operator`, null when it ends there. */
        function regionAfter(region, operator) {
            const { kind, brackets } = region;
            const last = region.last;
            region.last = operator;
            if (region.value >= 0 && brackets.length === region.value && operator === ',') region.value = -1;
            if ('([{'.includes(operator) || (operator === '<' && region.value < 0)) {
                const body = operator === '{' && brackets.length === 0 && last !== ':' && last !== '&'
                    && !['fields', 'variants', 'alias', 'let', 'cast'].includes(kind);
                if (body) return null;
                brackets.push(operator);
                return region;
            }
            if (')]}'.includes(operator) || (/^>+$/.test(operator) && brackets.at(-1) === '<')) {
                for (let count = operator.length; count > 0; count -= 1) {
                    if (brackets.length === 0) return null;
                    brackets.pop();
                }
                if (region.value > brackets.length) region.value = -1;
                return operator === '}' && brackets.length === 0 && (kind === 'fields' || kind === 'variants') ? null : region;
            }
            if (operator === ';' && (brackets.length === 0 || kind === 'let')) return null;
            if (operator === '=' && brackets.length > 0 && brackets.at(-1) !== '<') region.value = brackets.length;
            if (brackets.length > 0) return region;
            if (kind === 'let') {
                if (operator === ':') region.typed = true;
                return operator === '=' || operator === ':=' ? null : region;
            }
            if (kind === 'closure') return operator === '->' || operator === ',' || operator === '=' ? null : region;
            if (kind === 'signature') return operator === '=' ? null : region;
            if (kind === 'cast') return '&*.'.includes(operator) ? region : null;
            return region;
        }

        /** The class of a plain name in `region`; undefined outside of the types. */
        function nameInRegion(region, next) {
            if (!region || !region.typed || region.value >= 0) return undefined;
            const bracket = region.brackets.at(-1);
            const labelled = next.character === ':' || next.keyword === 'ALIAS';
            if (labelled && bracket === '(') return region.brackets.length === 1 ? 'parameter' : null;
            if (labelled && bracket === '{') return null;
            if (next.character === '(' && region.kind === 'variants') return 'function';
            return next.character === '.' ? 'namespace' : 'typeName';
        }

        /** Whether a cast ends with this word: `box`, `vector` and `mutable` take another. */
        function endsCast(token, contextual) {
            return !['BOX_OPERATOR', 'SLICE_OPERATOR', 'MUTABLE', 'DYN'].includes(token)
                && !['OPTION', 'RESULT', 'VECTOR'].includes(contextual);
        }

        /** A name's class outside of the types, from what follows it. */
        function plainName(next, state) {
            // `from a.b import c`: the modules, then the names taken from them.
            if (state.importing) return state.importing === 'FROM' || next.character === '.' ? 'namespace' : 'typeName';
            // `module io { ar: دخ }`: the module's name in each language.
            if (state.moduleNames) return next.character === ':' ? null : 'moduleName';
            return next.character === '(' && !next.spaced ? 'function' : null;
        }

        function literalSpans(kind, raw) {
            if (raw.startsWith('«') || kind === 'comment') return span(kind, raw);
            return raw.split(/(\\(?:[nrt\\"']|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}))/)
                .map((part, order) => (part ? span(order % 2 ? 'escape' : kind, part) : '')).join('');
        }

        const punctuation = new Set(['(', ')', '[', ']', '{', '}', ';', ',', '،']);

        function render(text) {
            let output = '';
            let index = 0;
            let pendingDeclarationName = null;
            let lineNumber = 0;
            // Set by `for` until its `in`, and by `type` until its `;`.
            const state = { forPattern: false, typeAlias: false, importing: null, moduleNames: false };
            let region = null;
            let afterDot = false;
            const lineDirections = text.split('\n').map(firstStrongDirection);

            while (index < text.length) {
                const literal = literalEnd(text, index);
                if (literal > index) {
                    const raw = text.slice(index, literal);
                    const kind = raw.startsWith('//') ? 'comment' : 'string';
                    output += literalSpans(kind, raw);
                    lineNumber += raw.split('\n').length - 1;
                    index = literal;
                    if (kind !== 'comment') {
                        pendingDeclarationName = null;
                        afterDot = false;
                    }
                    continue;
                }

                if (text[index] === "'" || text[index] === '$') {
                    // `'a` is a lifetime; `$name` a macro's capture, `$name: kind` in its pattern.
                    const end = identifierEnd(text, index + 1);
                    if (end > index + 1) {
                        const lifetime = text[index] === "'";
                        output += lifetime
                            ? span('punctuation', "'") + span('lifetime', text.slice(index + 1, end))
                            : span('metavariable', text.slice(index, end));
                        index = end;
                        pendingDeclarationName = null;
                        const colon = following(text, end);
                        const kind = !lifetime && colon.character === ':' ? following(text, colon.start + 1) : {};
                        if (kind.name !== undefined && fragmentKinds.has(kind.name)) {
                            output += escapeHtml(text.slice(end, colon.start)) + span('operator', ':')
                                + escapeHtml(text.slice(colon.start + 1, kind.start))
                                + escapeHtml(text.slice(kind.start, kind.end));
                            lineNumber += text.slice(end, kind.end).split('\n').length - 1;
                            index = kind.end;
                        }
                        continue;
                    }
                }

                if (text[index] === '@') {
                    // `@@name.path` is an attribute; `@public` is the modifier.
                    const signs = text.startsWith('@@', index) ? 2 : 1;
                    const name = following(text, index + signs);
                    if (name.name !== undefined && name.keyword !== 'PUBLIC') {
                        let end = name.end;
                        while (text[end] === '.' && identifierEnd(text, end + 1) > end + 1) end = identifierEnd(text, end + 1);
                        output += identifierAtom('attribute', text.slice(index, end), lineDirections[lineNumber] === 'rtl');
                        index = end;
                        pendingDeclarationName = null;
                        continue;
                    }
                }

                const indexedWildcard = text.slice(index).match(/^_[0-9]+/);
                if (indexedWildcard) {
                    output += technicalAtom('reserved', indexedWildcard[0]);
                    index += indexedWildcard[0].length;
                    pendingDeclarationName = null;
                    continue;
                }

                if (text[index] === '_') {
                    const nextIndex = index + 1;
                    const next = nextIndex < text.length ? text.codePointAt(nextIndex) : -1;
                    if (next < 0 || !isIdentifierRest(next)) {
                        output += '_';
                        index += 1;
                        pendingDeclarationName = null;
                        continue;
                    }
                }

                const current = text.codePointAt(index);
                if (current >= 0x30 && current <= 0x39) {
                    const number = matchNumber(text, index);
                    if (number) {
                        output += span('number', number);
                        index += number.length;
                        pendingDeclarationName = null;
                        continue;
                    }
                }

                if (isIdentifierStart(current)) {
                    let end = identifierEnd(text, index);
                    const word = text.slice(index, end);
                    const canonical = canonicalIdentifier(word);
                    // After a dot, and where a module is named, a reserved word is a
                    // name; a type's word is also the name of a `let` (`ليكن ص64: ...`).
                    const named = afterDot || pendingDeclarationName === 'module'
                        || (pendingDeclarationName === 'variable' && ['type', 'numericType'].includes(keywordMap.get(canonical)));
                    const member = afterDot;
                    afterDot = false;
                    const group = named ? undefined : keywordMap.get(canonical);
                    const isolateLatin = lineDirections[lineNumber] === 'rtl';
                    const contextual = named || group || pendingDeclarationName
                        ? null
                        : contextualKind(contextualWords.get(canonical), text, end, state);
                    const token = group ? keywordTokens.get(canonical) : undefined;
                    if (group || contextual) {
                        // Keep keywords transparent to paragraph-direction detection.
                        // Their own letters already carry the correct strong direction.
                        output += span(group || contextual, word);
                        // `width alias w: int` names a parameter, not a type.
                        pendingDeclarationName = token === 'ALIAS' && region ? null : declarationNames.get(canonical) || null;
                        if (token === 'FOR') state.forPattern = following(text, end).character !== '(';
                        if (token === 'TYPE') state.typeAlias = true;
                        if (token === 'IMPORT' || token === 'FROM') state.importing = token;
                        if (token === 'MODULE') state.moduleNames = true;
                        const contextualWord = contextual ? contextualWords.get(canonical) : undefined;
                        if (contextualWord === 'IN') state.forPattern = false;
                        if (contextualWord === 'MACRO') pendingDeclarationName = 'function';
                        // A type inside of a region belongs to it (`x: fn(int): int`).
                        if (starters.has(token)) region = null;
                        if (!region || region.value >= 0) region = regionOf(token, state) || region;
                        else if (region.kind === 'cast' && token !== 'AS' && endsCast(token, contextualWord)) region = null;
                        if (region) region.last = '';
                    } else if (!pendingDeclarationName && text[end] === '!' && '([{'.includes(following(text, end + 1).character || ' ')) {
                        // `name!(...)`: a macro call.
                        end += 1;
                        output += identifierAtom('function', text.slice(index, end), isolateLatin);
                    } else if (pendingDeclarationName) {
                        const kind = { type: 'typeName', module: 'moduleName', variable: null, function: 'function' }[pendingDeclarationName];
                        output += identifierAtom(kind, word, isolateLatin);
                        pendingDeclarationName = null;
                    } else {
                        // A dotted Latin path (std.io.println, compiler.source.provenance) is
                        // one LTR run; otherwise the neutral dots let the bidi algorithm
                        // reorder its segments inside an RTL line.
                        const path = isolateLatin && isLatinOnlyIdentifier(word) && text[end] === '.'
                            ? /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+/.exec(text.slice(index))
                            : null;
                        if (path) end = index + path[0].length;
                        const next = following(text, end);
                        const kind = member && !region ? plainName(next, state)
                            : nameInRegion(region, next) === undefined ? plainName(next, state) : nameInRegion(region, next);
                        if (path) {
                            const segments = path[0].split('.');
                            const before = state.importing || (region && region.typed && region.value < 0) ? 'namespace' : null;
                            const inner = segments.map((segment, order) => {
                                const own = order === segments.length - 1 ? kind : before;
                                return own ? span(own, segment) : escapeHtml(segment);
                            }).join(span('operator', '.'));
                            output += `<bdi class="syntax-ltr-identifier syntax-module-path" dir="ltr">${inner}</bdi>`;
                        } else {
                            output += identifierAtom(kind, word, isolateLatin);
                        }
                        if (region && region.kind === 'cast' && region.brackets.length === 0 && next.character !== '.') region = null;
                        if (region) region.last = '';
                    }
                    index = end;
                    continue;
                }

                const operator = matchOperator(text, index);
                if (operator) {
                    const lineDirection = lineDirections[lineNumber];
                    const presentationClass = operator === '->' && lineDirection === 'rtl'
                        ? 'syntax-rtl-arrow'
                        : '';
                    const generic = region && region.value < 0
                        && (operator === '<' || (/^>+$/.test(operator) && region.brackets.at(-1) === '<'));
                    const kind = generic ? 'angle' : punctuation.has(operator) ? 'punctuation' : 'operator';
                    output += shouldIsolateOperator(operator)
                        ? technicalAtom(kind, operator, presentationClass)
                        : span(kind, operator);
                    if (region) region = regionAfter(region, operator);
                    index += operator.length;
                    pendingDeclarationName = null;
                    // `..` is a range, and a word after it is no member.
                    afterDot = operator === '.' && text[index] !== '.' && text[index - 2] !== '.';
                    if (operator === ';' || operator === '{') state.forPattern = false;
                    if (operator === ';') {
                        state.typeAlias = false;
                        state.importing = null;
                        state.moduleNames = false;
                    }
                    continue;
                }

                const width = codePointWidth(current);
                const raw = text.slice(index, index + width);
                output += escapeHtml(raw);
                if (raw === '\n') lineNumber += 1;
                if (!/[\s\u200E\u200F\u061C]/u.test(raw)) pendingDeclarationName = null;
                index += width;
            }

            return output;
        }

        return Object.freeze({ render, canonicalIdentifier });
    }

    return Object.freeze({
        createRenderer,
        escapeHtml,
        technicalAtom,
        isLatinOnlyIdentifier,
        firstStrongDirection,
        createPresentationText,
        stripPresentationMarks,
        sourceOffsetFromPresentation,
        presentationOffsetFromSource,
        literalEnd,
        LRM,
        RLM,
    });
});
