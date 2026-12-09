import { describe, expect, it } from 'vitest';
import { formatSql } from './sqlFormat';

describe('formatSql', () => {
  it('capitalizes keywords and starts each clause on its own line', () => {
    expect(formatSql('select email from users;')).toBe('SELECT email\nFROM users;');
    expect(formatSql('select email, created_at from users where last_seen_at is null order by 2 desc limit 10')).toBe(
      'SELECT email, created_at\nFROM users\nWHERE last_seen_at IS NULL\nORDER BY 2 DESC\nLIMIT 10',
    );
  });

  it('puts joins and each AND / OR of a filter on their own lines, but not BETWEEN … AND', () => {
    expect(
      formatSql(
        "select u.email, count(*) from users u left join seasons s on s.user_id = u.id where s.number between 1 and 3 and u.email like '%@example.com' or u.id is null group by u.email having count(*) > 1",
      ),
    ).toBe(
      [
        'SELECT u.email, count(*)',
        'FROM users u',
        'LEFT JOIN seasons s ON s.user_id = u.id',
        'WHERE s.number BETWEEN 1 AND 3',
        "  AND u.email LIKE '%@example.com'",
        '  OR u.id IS NULL',
        'GROUP BY u.email',
        'HAVING count(*) > 1',
      ].join('\n'),
    );
  });

  it('leaves quotes, comments, column names after a dot and subqueries alone', () => {
    expect(formatSql(`select 'select from where', "Order", t.end -- from here\nfrom t where id in (select id from x where a = 1)`)).toBe(
      [`SELECT 'select from where', "Order", t.end -- from here`, 'FROM t', 'WHERE id IN (SELECT id FROM x WHERE a = 1)'].join('\n'),
    );
  });

  it('spaces operators, casts and signs like a person would', () => {
    expect(formatSql('select  x::text,-1 , a>=b,now()-interval \'1 day\' from t')).toBe("SELECT x::text, -1, a >= b, now() - INTERVAL '1 day'\nFROM t");
  });

  it('keeps a WITH query and UNION ALL readable', () => {
    expect(formatSql('with a as (select 1 as n) select n from a union all select 2')).toBe(
      'WITH a AS (SELECT 1 AS n)\nSELECT n\nFROM a\nUNION ALL\nSELECT 2',
    );
  });

  it('is stable: formatting twice changes nothing', () => {
    const once = formatSql("select a from b where c = 'x' and d in (1, 2) order by a");
    expect(formatSql(once)).toBe(once);
  });
});
