/**
 * Indexed in-memory database for invoking real registered Convex handlers.
 * Index names are ignored; equality predicates, `.filter()` with
 * field/eq/neq/and/or/not expressions,
 * ordering by insertion, `.first/.unique/.collect/.take`, insert and patch are
 * supported. It exercises authorization and scope logic, not Convex's
 * transaction scheduler or index selection.
 */
export type Row = Record<string, any> & { _id: string };
type Handler = { _handler: (ctx: any, args: any) => Promise<any> };

export const handler = (registered: unknown) => (registered as Handler)._handler;

/** Convex filter expressions: field reads and eq/neq/and/or/not over rows. */
type Expression = (row: Row) => unknown;
const operand = (value: any): Expression => (typeof value === "function" ? value : () => value);
export const filterBuilder = {
  field: (field: string): Expression => (row) => row[field],
  eq: (left: any, right: any): Expression => (row) => operand(left)(row) === operand(right)(row),
  neq: (left: any, right: any): Expression => (row) => operand(left)(row) !== operand(right)(row),
  and: (...terms: any[]): Expression => (row) => terms.every((term) => operand(term)(row)),
  or: (...terms: any[]): Expression => (row) => terms.some((term) => operand(term)(row)),
  not: (term: any): Expression => (row) => !operand(term)(row),
};

export function memoryDb(seed: Record<string, Row[]>) {
  const tables = new Map<string, Row[]>(
    Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => structuredClone(row))]),
  );
  const rows = (table: string) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };
  let sequence = 0;
  const db: any = {
    get: async (id: string) => [...tables.values()].flat().find((row) => row._id === id) ?? null,
    insert: async (table: string, value: Record<string, unknown>) => {
      const _id = `${table}:${++sequence}`;
      rows(table).push({ ...JSON.parse(JSON.stringify(value)), _id, _creationTime: sequence });
      return _id;
    },
    patch: async (id: string, value: Record<string, unknown>) => {
      const row = await db.get(id);
      if (!row) throw new Error(`Missing row ${id}`);
      for (const [key, next] of Object.entries(value)) {
        if (next === undefined) delete row[key];
        else row[key] = next;
      }
    },
    query: (table: string) => {
      const predicates: Array<(row: Row) => boolean> = [];
      let descending = false;
      const selected = () => {
        const matching = rows(table).filter((row) => predicates.every((predicate) => predicate(row)));
        return descending ? [...matching].reverse() : matching;
      };
      const index: any = {
        eq: (field: string, value: unknown) => {
          predicates.push((row) => row[field] === value);
          return index;
        },
      };
      const builder: any = {
        withIndex: (_name: string, apply?: (q: any) => unknown) => {
          apply?.(index);
          return builder;
        },
        filter: (apply: (q: typeof filterBuilder) => Expression) => {
          const expression = apply(filterBuilder);
          predicates.push((row) => Boolean(expression(row)));
          return builder;
        },
        order: (direction: string) => {
          descending = direction === "desc";
          return builder;
        },
        first: async () => selected()[0] ?? null,
        unique: async () => {
          const matches = selected();
          if (matches.length > 1) throw new Error(`Non-unique ${table}`);
          return matches[0] ?? null;
        },
        collect: async () => selected(),
        take: async (count: number) => selected().slice(0, count),
      };
      return builder;
    },
  };
  return { db, rows };
}

export const operatorCtx = (db: unknown, subject: string | null) => ({
  db,
  auth: {
    getUserIdentity: async () => (subject ? { subject, tokenIdentifier: `issuer|${subject}` } : null),
  },
});
