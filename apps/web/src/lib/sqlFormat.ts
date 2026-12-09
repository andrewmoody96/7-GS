// The Query page's Format button: SQL keywords in capitals and each main clause on its own
// line, the rest left as written.
//
//   select email, created_at from users where last_seen_at is null order by 2 desc
//   →
//   SELECT email, created_at
//   FROM users
//   WHERE last_seen_at IS NULL
//   ORDER BY 2 DESC
//
// Only the outer query is broken into lines; a subquery in parentheses stays on its line.
// Text in quotes and comments is never changed. Function names keep the case they're typed in.

type Kind = 'space' | 'comment' | 'string' | 'word' | 'quoted' | 'number' | 'op' | 'punct';
interface Token {
  kind: Kind;
  text: string;
}

/** Words written in capitals. Type names (`::text`) and common column names (`name`, `date`) aren't here. */
export const SQL_KEYWORDS = new Set(
  `select from where and or not null is in as on join left right inner outer full cross natural
  group by order having limit offset distinct case when then else end asc desc union all intersect
  except with like ilike between exists true false nulls first last using over partition filter
  window interval any some cast values lateral recursive fetch next rows only similar to escape
  collate default`.split(/\s+/),
);

/** Clauses that start a line in the outer query. */
const CLAUSES = new Set(['select', 'from', 'where', 'having', 'limit', 'offset', 'union', 'intersect', 'except', 'window', 'fetch']);
const JOIN_MODIFIERS = new Set(['left', 'right', 'full', 'inner', 'cross', 'natural', 'outer']);

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const push = (kind: Kind, end: number) => {
    tokens.push({ kind, text: sql.slice(i, end) });
    i = end;
  };
  while (i < sql.length) {
    const c = sql[i]!;
    const rest = sql.slice(i);
    if (/\s/.test(c)) push('space', i + /^\s+/.exec(rest)![0].length);
    else if (rest.startsWith('--')) push('comment', rest.includes('\n') ? i + rest.indexOf('\n') : sql.length);
    else if (rest.startsWith('/*')) push('comment', rest.includes('*/', 2) ? i + rest.indexOf('*/', 2) + 2 : sql.length);
    else if (c === "'" || c === '"') {
      // '' (or "") inside is an escaped quote.
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c && sql[j + 1] === c) j += 2;
        else if (sql[j] === c) break;
        else j++;
      }
      push(c === "'" ? 'string' : 'quoted', Math.min(sql.length, j + 1));
    } else if (rest.startsWith('$')) {
      const dollar = /^\$([A-Za-z_]\w*)?\$/.exec(rest);
      if (dollar) {
        const close = rest.indexOf(dollar[0], dollar[0].length);
        push('string', close < 0 ? sql.length : i + close + dollar[0].length);
      } else push('word', i + (/^\$\d*/.exec(rest)![0].length || 1));
    } else if (/[A-Za-z_]/.test(c)) push('word', i + /^[A-Za-z_][\w$]*/.exec(rest)![0].length);
    else if (/\d/.test(c) || (c === '.' && /\d/.test(sql[i + 1] ?? ''))) push('number', i + /^(\d*\.?\d+(e[+-]?\d+)?|\d+\.)/i.exec(rest)![0].length);
    else if (/[(),;.[\]]/.test(c) && !rest.startsWith('::')) push('punct', i + 1);
    else push('op', i + (/^(::|->>|->|#>>|#>|<=|>=|<>|!=|\|\||!~~\*|!~~|~~\*|~~|!~\*|!~|~\*|@>|<@|&&)/.exec(rest)?.[0].length ?? 1));
  }
  return tokens;
}

export function formatSql(sql: string): string {
  const tokens = tokenize(sql).filter((t) => t.kind !== 'space');
  const words = (k: number) => (tokens[k]?.kind === 'word' ? tokens[k]!.text.toLowerCase() : null);
  const lines: string[] = [];
  let line = '';
  let depth = 0;
  let clause = '';
  let betweenOpen = false;
  let prev: Token | null = null;
  let forceBreak = false;

  const newLine = (indent = '') => {
    if (line.trim()) lines.push(line.trimEnd());
    line = indent;
  };

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    const lower = t.kind === 'word' ? t.text.toLowerCase() : null;
    const afterDot = prev?.text === '.';
    const keyword = lower !== null && !afterDot && SQL_KEYWORDS.has(lower);
    let text = keyword ? t.text.toUpperCase() : t.text;

    // Where a new line starts (outer query only).
    let indent: string | null = null;
    if (forceBreak) indent = '';
    if (keyword && depth === 0 && prev !== null) {
      const next = words(k + 1);
      if (CLAUSES.has(lower!)) indent = '';
      else if ((lower === 'group' || lower === 'order') && next === 'by') indent = '';
      else if (lower === 'join' && !JOIN_MODIFIERS.has(words(k - 1) ?? '')) indent = '';
      else if (JOIN_MODIFIERS.has(lower!) && lower !== 'outer' && !JOIN_MODIFIERS.has(words(k - 1) ?? '')) {
        // LEFT [OUTER] JOIN, CROSS JOIN, NATURAL LEFT JOIN…
        let j = k + 1;
        while (JOIN_MODIFIERS.has(words(j) ?? '')) j++;
        if (words(j) === 'join') indent = '';
      } else if ((lower === 'and' || lower === 'or') && (clause === 'where' || clause === 'having' || clause === 'on')) {
        if (lower === 'and' && betweenOpen) betweenOpen = false;
        else indent = '  ';
      }
    }
    if (keyword && lower === 'between') betweenOpen = true;
    if (keyword && depth === 0 && ['select', 'from', 'where', 'having', 'group', 'order', 'limit', 'join', 'on'].includes(lower!)) clause = lower!;
    // A word after SELECT … UNION ALL stays on UNION's line.
    if (lower === 'all' && words(k - 1) === 'union') indent = null;

    if (indent !== null && prev !== null) {
      newLine(indent);
      forceBreak = false;
    }

    // Spacing.
    const atStart = line.trim() === '';
    const noSpaceBefore = t.text === ',' || t.text === ')' || t.text === ';' || t.text === '.' || t.text === '::' || t.text === ']' || t.text === '[';
    const prevText = prev?.text ?? '';
    const prevKeyword = prev?.kind === 'word' && SQL_KEYWORDS.has(prevText.toLowerCase());
    const noSpaceAfterPrev =
      prevText === '(' || prevText === '.' || prevText === '::' || prevText === '[' || ((prevText === '-' || prevText === '+') && isUnary(tokens, k - 1));
    const call = t.text === '(' && (prev?.kind === 'word' || prev?.kind === 'quoted') && !prevKeyword;
    if (!atStart && !noSpaceBefore && !noSpaceAfterPrev && !call) line += ' ';
    if (t.kind === 'comment' && t.text.startsWith('--')) text = t.text.trimEnd();
    line += text;

    if (t.text === '(') depth++;
    if (t.text === ')') depth = Math.max(0, depth - 1);
    if (t.text === ';' || (t.kind === 'comment' && t.text.startsWith('--'))) forceBreak = true;
    if (t.text === ';') clause = '';
    prev = t;
  }
  newLine();
  return lines.join('\n');
}

/** A + or - with no left operand: after an operator, "(", "," or a keyword, or first. */
function isUnary(tokens: Token[], k: number): boolean {
  const before = tokens[k - 1];
  if (!before) return true;
  if (before.kind === 'op') return true;
  if (before.text === '(' || before.text === ',') return true;
  return before.kind === 'word' && SQL_KEYWORDS.has(before.text.toLowerCase()) && !['null', 'true', 'false', 'end'].includes(before.text.toLowerCase());
}
