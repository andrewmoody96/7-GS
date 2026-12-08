// The Query page's editor (CodeMirror): SQL coloring, and suggestions for keywords and the
// database's own tables and columns as you type. Loaded only with the Query page.

import { autocompletion, completionKeymap, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { PostgreSQL } from '@codemirror/lang-sql';
import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { SQL_KEYWORDS } from '../lib/sqlFormat';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

export interface SchemaTable {
  name: string;
  columns: { name: string; type: string }[];
}

/**
 * Columns to suggest for a bare word (no `table.` in front): those of the tables the query
 * names after FROM or JOIN, or every table's when it names none yet.
 */
/** Shorter names for the long Postgres types. */
const SHORT_TYPES: Record<string, string> = {
  'timestamp with time zone': 'timestamptz',
  'timestamp without time zone': 'timestamp',
  'character varying': 'varchar',
  'double precision': 'float8',
};
const shortType = (type: string) => SHORT_TYPES[type] ?? type;

/** Keywords to suggest: the everyday ones, and the two-word clauses whole. */
const KEYWORDS = [
  ...[...SQL_KEYWORDS].filter((k) => !['by', 'outer', 'natural', 'lateral', 'recursive', 'collate', 'escape', 'similar', 'to', 'some', 'fetch', 'next', 'rows', 'only'].includes(k)),
  'group by',
  'order by',
  'left join',
  'is null',
  'is not null',
].map((k) => ({ label: k.toUpperCase(), type: 'keyword', boost: -2 }));

export function columnsInScope(doc: string, tables: readonly SchemaTable[]): { label: string; detail: string }[] {
  const named = new Set([...doc.matchAll(/\b(?:from|join)\s+"?([A-Za-z_]\w*)"?/gi)].map((m) => m[1]!.toLowerCase()));
  const pool = named.size > 0 ? tables.filter((t) => named.has(t.name.toLowerCase())) : tables;
  const seen = new Map<string, { label: string; detail: string }>();
  for (const t of pool) {
    for (const c of t.columns) {
      const had = seen.get(c.name);
      seen.set(c.name, { label: c.name, detail: had ? 'several tables' : `${t.name} · ${shortType(c.type)}` });
    }
  }
  return [...seen.values()];
}

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--sql-keyword)', fontWeight: '700' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--sql-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--sql-number)' },
  { tag: [tags.lineComment, tags.blockComment, tags.comment], color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--text-muted)' },
  { tag: tags.typeName, color: 'var(--sql-number)' },
]);

const theme = EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--surface)', fontSize: '16px' },
  '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', padding: '10px 0', caretColor: 'var(--text)' },
  '.cm-line': { padding: '0 12px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-placeholder': { color: 'var(--text-faint)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-soft)' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' },
  '.cm-tooltip': { border: '1.5px solid var(--border-strong)', borderRadius: '10px', backgroundColor: 'var(--surface)', overflow: 'hidden' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', maxHeight: '13em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '6px 10px', lineHeight: '1.3' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' },
  '.cm-completionDetail': { marginLeft: '10px', fontStyle: 'normal', opacity: '0.7', fontSize: '0.85em' },
  '.cm-completionIcon': { display: 'none' },
});

export function SqlEditor({
  value,
  onChange,
  onRun,
  tables,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  tables: readonly SchemaTable[];
  /** The accessible name (the field's label id). */
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The latest callbacks and schema, read by the editor's long-lived handlers.
  const latest = useRef({ onChange, onRun, tables });
  latest.current = { onChange, onRun, tables };

  useEffect(() => {
    // Postgres coloring; the suggestions are all ours (the dialect's own list is every keyword there is).
    const language = new LanguageSupport(PostgreSQL.language);
    const columns = (ctx: CompletionContext): CompletionResult | null => {
      const word = ctx.matchBefore(/[A-Za-z_]\w*/);
      if (!word || (word.from === word.to && !ctx.explicit)) return null;
      if (ctx.state.sliceDoc(word.from - 1, word.from) === '.') return null; // table.column: see below
      const doc = ctx.state.doc.toString();
      const tableNames = latest.current.tables.map((t) => ({ label: t.name, detail: 'table', boost: -1 }));
      return { from: word.from, options: [...columnsInScope(doc, latest.current.tables), ...tableNames, ...KEYWORDS], validFor: /^\w*$/ };
    };
    const qualified = (ctx: CompletionContext): CompletionResult | null => {
      const m = ctx.matchBefore(/"?([A-Za-z_]\w*)"?\.\w*/);
      if (!m) return null;
      const doc = ctx.state.doc.toString();
      const [name, part] = m.text.replace(/"/g, '').split('.') as [string, string];
      // An alias (`from users u` → u.) or the table's own name.
      const alias = new RegExp(`\\b(?:from|join)\\s+"?([A-Za-z_]\\w*)"?\\s+(?:as\\s+)?${name}\\b`, 'i').exec(doc)?.[1] ?? name;
      const table = latest.current.tables.find((t) => t.name.toLowerCase() === alias.toLowerCase());
      if (!table) return null;
      return {
        from: m.to - part.length,
        options: table.columns.map((c) => ({ label: c.name, detail: shortType(c.type) })),
        validFor: /^\w*$/,
      };
    };
    const state = EditorState.create({
      doc: value,
      extensions: [
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                latest.current.onRun();
                return true;
              },
            },
          ]),
        ),
        history(),
        language,
        language.language.data.of({ autocomplete: qualified }),
        language.language.data.of({ autocomplete: columns }),
        autocompletion({ icons: false, activateOnTypingDelay: 50, filterStrict: true }),
        keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(highlight),
        theme,
        EditorView.lineWrapping,
        placeholder('select * from users'),
        EditorView.contentAttributes.of({
          autocorrect: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          'aria-labelledby': label,
          'aria-multiline': 'true',
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) latest.current.onChange(u.state.doc.toString());
        }),
      ],
    });
    const v = new EditorView({ state, parent: host.current! });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is made once; later values arrive through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A value set from outside (an example, Format) replaces the text.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value }, selection: { anchor: value.length } });
    }
  }, [value]);

  return <div ref={host} className="input query__editor" />;
}
