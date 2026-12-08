// Team → Settings → Query (ADMIN_EMAILS only): read-only SQL on the live database. The
// server sorts and pages the whole result (50 rows a page), so a phone only ever holds one
// page; Download CSV has every row, in the order shown.

import type { AdminQueryResultDto, AdminQuerySortDto } from '@7gs/contracts';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { isApiError } from '../api/client';
import { useApi } from '../app/context';
import { errorMessage } from '../app/errors';
import { useAdminAccountsQuery } from '../app/queries';
import { EmptyState, Loading } from '../components/States';
import { vocab } from '../vocab';
import { formatSql } from '../lib/sqlFormat';
import { SqlEditor } from '../components/SqlEditor';
import { AdminUnlock } from './Accounts';

const DRAFT_KEY = '7gs.admin.query';

/** Starting points, so a phone doesn't have to type the table names. */
export const EXAMPLES: { label: string; sql: string }[] = [
  { label: 'Accounts', sql: 'select email, display_name, created_at, last_seen_at\nfrom users' },
  { label: 'Sign-in requests', sql: 'select email, outcome, requested_at\nfrom sign_in_requests' },
  { label: 'Tables', sql: "select table_name\nfrom information_schema.tables\nwhere table_schema = 'public'" },
];

interface Ran {
  sql: string;
  page: number;
  sort: AdminQuerySortDto | null;
}

/** A header tap: newest/largest first, then smallest first, then the query's own order. */
export function nextSort(current: AdminQuerySortDto | null, column: number): AdminQuerySortDto | null {
  if (current?.column !== column) return { column, dir: 'desc' };
  return current.dir === 'desc' ? { column, dir: 'asc' } : null;
}

function readDraft(): string {
  try {
    return window.localStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveDraft(sql: string): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, sql);
  } catch {
    // Private mode: the draft just isn't kept.
  }
}

/** Save the CSV: the share sheet on a phone (Save to Files), a download elsewhere. */
async function saveCsv(csv: string): Promise<void> {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const name = `query-${stamp}.csv`;
  const file = new File([csv], name, { type: 'text/csv' });
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function QueryScreen() {
  const api = useApi();
  const editorId = useId();
  const [draft, setDraft] = useState(readDraft);
  const [ran, setRan] = useState<Ran | null>(null);
  // Whether the admin pages are unlocked on this device (the unlock form shows first if not).
  const probe = useAdminAccountsQuery();
  // Tables and columns for the editor's suggestions (none until unlocked).
  const schema = useQuery({
    queryKey: ['admin', 'schema'],
    queryFn: () => api.call('adminSchema'),
    enabled: probe.isSuccess,
    retry: false,
    staleTime: 5 * 60_000,
  });

  const result = useQuery({
    queryKey: ['admin', 'query', ran],
    queryFn: () => api.call('adminQuery', { body: ran! }),
    enabled: ran !== null,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
  const csv = useMutation({
    mutationFn: async () => {
      const r = await api.call('adminQueryCsv', { body: { sql: ran!.sql, sort: ran!.sort } });
      await saveCsv(r.csv);
      return r;
    },
  });

  const failed = probe.error ?? result.error;
  const reason = isApiError(failed) ? failed.reason : undefined;
  const run = () => {
    const sql = draft.trim();
    if (!sql) return;
    saveDraft(draft);
    csv.reset();
    // The same query again re-runs it (fresh data).
    if (ran?.sql === sql && ran.page === 1 && ran.sort === null) void result.refetch();
    else setRan({ sql, page: 1, sort: null });
  };

  if (probe.isPending) {
    return (
      <QueryPage>
        <Loading label="Checking access" />
      </QueryPage>
    );
  }
  if (reason === 'ADMIN_LOCKED') {
    return (
      <QueryPage>
        <AdminUnlock
          onUnlocked={() => {
            void probe.refetch();
            if (ran) void result.refetch();
          }}
        />
      </QueryPage>
    );
  }
  if (reason === 'PASSWORD_NOT_SET') {
    return (
      <QueryPage>
        <EmptyState title="Set a password first">
          <p>
            The admin pages need a password on top of your email. Add one in <Link to="/team/settings">Settings → Password</Link>, then
            come back.
          </p>
        </EmptyState>
      </QueryPage>
    );
  }

  const data = result.data;
  return (
    <QueryPage>
      <form
        className="card form query__form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="query__label">
          <span className="field__label" id={editorId}>
            SQL
          </span>
          <button type="button" className="btn btn--small" disabled={!draft.trim()} onClick={() => setDraft(formatSql(draft))}>
            Format
          </button>
        </div>
        <SqlEditor value={draft} onChange={setDraft} onRun={run} tables={schema.data?.tables ?? []} label={editorId} />
        <div className="query__examples" aria-label="Examples">
          {EXAMPLES.map((x) => (
            <button key={x.label} type="button" className="query__example" onClick={() => setDraft(x.sql)}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="field__hint">
          Read-only: a query can read every table but never change anything. Queries stop after 20 seconds. Suggestions show as you type.
        </p>
        <div className="query__actions">
          <button type="submit" className="btn btn--primary" disabled={!draft.trim() || result.isFetching}>
            {result.isFetching && !result.isPlaceholderData ? 'Running…' : 'Run'}
          </button>
          <button type="button" className="btn" disabled={!data || csv.isPending} onClick={() => csv.mutate()}>
            {csv.isPending ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
        {csv.isError ? (
          <p className="notice notice--error" role="alert">
            {errorMessage(csv.error)}
          </p>
        ) : csv.data?.clipped ? (
          <p className="notice">The CSV has the first {csv.data.rows.toLocaleString()} rows: the most a download holds.</p>
        ) : null}
      </form>

      {result.isError ? (
        <p className="notice notice--error query__error" role="alert">
          {errorMessage(result.error)}
        </p>
      ) : data && ran ? (
        <Results
          data={data}
          sort={ran.sort}
          busy={result.isFetching}
          onSort={(column) => setRan({ ...ran, page: 1, sort: nextSort(ran.sort, column) })}
          onPage={(page) => setRan({ ...ran, page })}
        />
      ) : null}
    </QueryPage>
  );
}

function QueryPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="screen screen--team screen--query">
      <header className="screen__head">
        <div>
          <p className="screen__kicker">
            <Link to="/team">{vocab.tabs.team}</Link> / <Link to="/team/settings">Settings</Link> /
          </p>
          <h1 className="screen__title">Query</h1>
        </div>
      </header>
      {children}
    </div>
  );
}

function Results({
  data,
  sort,
  busy,
  onSort,
  onPage,
}: {
  data: AdminQueryResultDto;
  sort: AdminQuerySortDto | null;
  busy: boolean;
  onSort: (column: number) => void;
  onPage: (page: number) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const first = (data.page - 1) * data.pageSize;
  return (
    <section className={`query__results${busy ? ' is-busy' : ''}`} aria-busy={busy}>
      <p className="query__meta muted">
        {data.total.toLocaleString()} {data.total === 1 ? 'row' : 'rows'} · {data.ms.toLocaleString()} ms
        {sort ? ` · sorted by ${data.columns[sort.column - 1]} ${sort.dir === 'desc' ? '↓' : '↑'}` : ''}
      </p>
      {data.columns.length === 0 ? null : (
        <div className="query__scroll">
          <table className="query__table">
            <thead>
              <tr>
                <th scope="col" className="query__n">
                  #
                </th>
                {data.columns.map((name, i) => {
                  const on = sort?.column === i + 1 ? sort.dir : null;
                  return (
                    <th key={i} scope="col" aria-sort={on === 'desc' ? 'descending' : on === 'asc' ? 'ascending' : 'none'}>
                      <button type="button" className="query__sort" onClick={() => onSort(i + 1)}>
                        {name}
                        <span className="query__arrow" aria-hidden="true">
                          {on === 'desc' ? '↓' : on === 'asc' ? '↑' : ''}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, r) => (
                <tr key={first + r}>
                  <td className="query__n">{first + r + 1}</td>
                  {row.map((v, c) => {
                    const key = `${first + r}:${c}`;
                    return (
                      <td
                        key={c}
                        className={`${v === null ? 'is-null' : ''}${open === key ? ' is-open' : ''}`}
                        onClick={() => setOpen(open === key ? null : key)}
                      >
                        {v ?? 'null'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.total === 0 ? <p className="muted">No rows.</p> : null}
      {pages > 1 ? (
        <nav className="query__pager" aria-label="Pages">
          <button type="button" className="btn btn--small" disabled={data.page <= 1 || busy} onClick={() => onPage(data.page - 1)}>
            ‹ Prev
          </button>
          <span>
            Page {data.page} of {pages}
          </span>
          <button type="button" className="btn btn--small" disabled={data.page >= pages || busy} onClick={() => onPage(data.page + 1)}>
            Next ›
          </button>
        </nav>
      ) : null}
    </section>
  );
}
