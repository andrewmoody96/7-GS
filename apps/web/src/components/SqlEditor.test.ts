import { describe, expect, it } from 'vitest';
import { columnsInScope } from './SqlEditor';

const tables = [
  { name: 'users', columns: [{ name: 'id', type: 'uuid' }, { name: 'email', type: 'text' }] },
  { name: 'seasons', columns: [{ name: 'id', type: 'uuid' }, { name: 'number', type: 'integer' }] },
];

describe('column suggestions', () => {
  it('offers the columns of the tables after FROM and JOIN', () => {
    expect(columnsInScope('select  from users', tables).map((c) => c.label)).toEqual(['id', 'email']);
    expect(columnsInScope('select  from users u join seasons s on true', tables)).toEqual([
      { label: 'id', detail: 'several tables' },
      { label: 'email', detail: 'users · text' },
      { label: 'number', detail: 'seasons · integer' },
    ]);
  });

  it('offers every column before the query names a table', () => {
    expect(columnsInScope('select ', tables).map((c) => c.label)).toEqual(['id', 'email', 'number']);
  });
});
