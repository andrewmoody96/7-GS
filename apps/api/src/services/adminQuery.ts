// The admin Query page: a read-only SQL query, a page at a time, sorted by any column, or
// the whole result as CSV.
//
// The query runs in a READ ONLY transaction (nothing can change, whatever it says) with a
// statement timeout under Heroku's 30-second request limit, so a runaway query stops
// instead of holding a connection the app needs. It's wrapped as a subquery so the server
// can sort and page it:
//
//   SELECT q.c1::text, … FROM (<query>) AS q(c1, …) ORDER BY q.cN LIMIT 50 OFFSET …
//
// Renaming the columns keeps results with repeated names (two `id`s from a join) apart,
// and sorting on q.cN sorts by the real type (numbers as numbers, times as times) while
// every value comes back as text, exactly as Postgres prints it.

import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { validationFailed } from '../errors';

export const ADMIN_PAGE_SIZE = 50;
/** A download holds at most this many rows. */
export const ADMIN_CSV_MAX_ROWS = 100_000;
/** Longer values are cut short on the page (the CSV has them in full). */
export const ADMIN_CELL_MAX = 300;
const STATEMENT_TIMEOUT = '20s';

export interface QuerySort {
  column: number;
  dir: 'asc' | 'desc';
}

/** Trailing semicolons and whitespace off; the query must be one statement. */
function cleaned(query: string): string {
  return query.trim().replace(/[\s;]+$/, '');
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  const rows = (result as { rows?: Record<string, unknown>[] }).rows;
  if (!rows) throw new Error('Unexpected execute() result');
  return rows;
}

/** Column names from a result (postgres.js: `columns`; PGlite: `fields`). */
function namesOf(result: unknown): string[] {
  const r = result as { columns?: { name: string }[]; fields?: { name: string }[] };
  const list = r.fields ?? r.columns;
  if (!list) throw new Error('Unexpected execute() result');
  return list.map((f) => f.name);
}

/** The database's own message, without the driver's "Failed query: …" wrapper. */
function messageOf(error: unknown): string {
  let e: unknown = error;
  while (e instanceof Error && e.cause instanceof Error) e = e.cause;
  return e instanceof Error ? e.message : String(error);
}

async function readOnly<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`));
      return work(tx);
    });
  } catch (error) {
    const message = messageOf(error);
    const friendly = /statement timeout/i.test(message)
      ? `The query took longer than ${STATEMENT_TIMEOUT.replace('s', ' seconds')} and was stopped.`
      : /read-only transaction/i.test(message)
        ? 'This page only reads: the query tried to change something.'
        : message;
    throw validationFailed([{ path: 'sql', message: friendly }], friendly);
  }
}

interface Shaped {
  columns: string[];
  /** SELECT … FROM (query) AS q(c1, …) — add ORDER BY / LIMIT after it. */
  select: (cell: (ref: string) => string, extra?: string) => string;
  orderBy: string;
}

async function shape(tx: Db, query: string, sort: QuerySort | null): Promise<Shaped> {
  const inner = `(\n${cleaned(query)}\n)`;
  const columns = namesOf(await tx.execute(sql.raw(`SELECT * FROM ${inner} AS q LIMIT 0`)));
  const refs = columns.map((_, i) => `c${i + 1}`);
  const from = `FROM ${inner} AS q(${refs.join(', ')})`;
  if (sort && sort.column > columns.length) throw new Error(`There is no column ${sort.column} to sort by.`);
  return {
    columns,
    select: (cell, extra = '') =>
      `SELECT ${[...refs.map((r) => `${cell(`q.${r}`)} AS ${r}`), ...(extra ? [extra] : [])].join(', ') || '1 AS c0'} ${from}`,
    orderBy: sort ? ` ORDER BY q.c${sort.column} ${sort.dir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST` : '',
  };
}

const asRow = (row: Record<string, unknown>, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const v = row[`c${i + 1}`];
    return v === null || v === undefined ? null : String(v);
  });

export async function runAdminQuery(db: Db, query: string, page: number, sort: QuerySort | null, now = () => performance.now()) {
  return readOnly(db, async (tx) => {
    const started = now();
    const s = await shape(tx, query, sort);
    const clip = (ref: string) => `left(${ref}::text, ${ADMIN_CELL_MAX + 1})`;
    const offset = (page - 1) * ADMIN_PAGE_SIZE;
    const listed = rowsOf(
      await tx.execute(
        sql.raw(`${s.select(clip, 'count(*) OVER () AS total')}${s.orderBy} LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${offset}`),
      ),
    );
    const total =
      listed.length > 0
        ? Number(listed[0]!.total)
        : Number(rowsOf(await tx.execute(sql.raw(`SELECT count(*) AS total FROM (\n${cleaned(query)}\n) AS q`)))[0]!.total);
    const rows = listed.map((row) =>
      asRow(row, s.columns.length).map((v) => (v !== null && v.length > ADMIN_CELL_MAX ? `${v.slice(0, ADMIN_CELL_MAX)}…` : v)),
    );
    return { columns: s.columns, rows, total, page, pageSize: ADMIN_PAGE_SIZE, ms: Math.round(now() - started) };
  });
}

/** One CSV field: quoted when it has a comma, quote or line break. Null is empty. */
function csvField(v: string | null): string {
  if (v === null) return '';
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export async function runAdminQueryCsv(db: Db, query: string, sort: QuerySort | null) {
  return readOnly(db, async (tx) => {
    const s = await shape(tx, query, sort);
    const listed = rowsOf(await tx.execute(sql.raw(`${s.select((ref) => `${ref}::text`)}${s.orderBy} LIMIT ${ADMIN_CSV_MAX_ROWS + 1}`)));
    const clipped = listed.length > ADMIN_CSV_MAX_ROWS;
    const rows = listed.slice(0, ADMIN_CSV_MAX_ROWS).map((row) => asRow(row, s.columns.length));
    const lines = [s.columns, ...rows].map((r) => r.map(csvField).join(','));
    return { csv: `${lines.join('\r\n')}\r\n`, rows: rows.length, clipped };
  });
}

/** Every table in the app's schema with its columns, in column order. */
export async function adminSchema(db: Db) {
  const rows = rowsOf(
    await db.execute(sql`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position`),
  );
  const tables = new Map<string, { name: string; type: string }[]>();
  for (const r of rows) {
    const name = String(r.table_name);
    if (!tables.has(name)) tables.set(name, []);
    tables.get(name)!.push({ name: String(r.column_name), type: String(r.data_type) });
  }
  return { tables: [...tables].map(([name, columns]) => ({ name, columns })) };
}
