// External scanner for SultanC raw strings: «...» with balanced nesting.
// Backslashes and quotes inside have no special meaning
// (compiler/sultanc_lexer/src/text.sn). The scanner is stateless: a raw string
// is always lexed from its opening «, so nothing needs serializing.
//
// It also answers during error recovery, where tree-sitter asks for every
// external token: `«` starts nothing else, and reading what it quotes as code
// would spread the error.

#include "tree_sitter/parser.h"

enum TokenType { RAW_STRING };

#define OPEN 0x00AB   // «
#define CLOSE 0x00BB  // »

void *tree_sitter_sultanc_external_scanner_create(void) { return NULL; }
void tree_sitter_sultanc_external_scanner_destroy(void *payload) { (void)payload; }
unsigned tree_sitter_sultanc_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload; (void)buffer;
  return 0;
}
void tree_sitter_sultanc_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload; (void)buffer; (void)length;
}

// The separators the compiler's lexer skips; grammar.js `extras` lists the same.
static bool is_separator(int32_t c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == 0x00A0 || c == 0x061C ||
         (c >= 0x2000 && c <= 0x200A) || c == 0x200E || c == 0x200F || c == 0x2028 || c == 0x2029 ||
         c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF;
}

bool tree_sitter_sultanc_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  (void)payload;
  if (!valid_symbols[RAW_STRING]) return false;
  while (is_separator(lexer->lookahead)) lexer->advance(lexer, true);
  if (lexer->lookahead != OPEN) return false;
  lexer->advance(lexer, false);
  unsigned depth = 1;
  // An unterminated string still ends at the end of the file, so the rest is
  // not re-tokenized as code while the user is typing.
  while (depth > 0 && !lexer->eof(lexer)) {
    if (lexer->lookahead == OPEN) depth++;
    else if (lexer->lookahead == CLOSE) depth--;
    lexer->advance(lexer, false);
  }
  lexer->mark_end(lexer);
  lexer->result_symbol = RAW_STRING;
  return true;
}
