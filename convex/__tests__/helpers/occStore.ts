import type { Row } from "./attemptClaimTables";

/**
 * Minimal optimistic-concurrency model of Convex's serializable mutations, for qualification tests.
 *
 * Each transaction runs the real handler against a private snapshot taken when it starts. At commit it is
 * validated against every transaction committed since: if any of them wrote a document this one read, or
 * wrote to a table this one queried, it conflicts and is retried on a fresh snapshot, exactly as Convex
 * retries a mutation that hit an OCC conflict. Query reads are tracked per table (a superset of Convex's
 * index-range tracking), so this can only retry more often than Convex, never less.
 *
 * It is a model, not Convex: it does not prove the platform's scheduler. It proves that the claim logic is
 * correct under the isolation Convex documents, including forced overlap of two transactions.
 */
export class OccStore {
  readonly scheduled: unknown[] = [];
  conflicts = 0;
  commits = 0;
  private seq = 0;
  private readonly log: Array<{ seq: number; writes: Set<string> }> = [];
  constructor(readonly tables: Record<string, Row[]>) {}

  find(id: string) {
    return Object.values(this.tables).flat().find((row) => row._id === id);
  }
  rows(table: string) {
    return this.tables[table] ?? [];
  }

  async transaction<T>(handler: (ctx: any) => Promise<T>, maxAttempts = 12): Promise<T> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const startSeq = this.seq;
      const snapshot = structuredClone(this.tables);
      const reads = new Set<string>();
      const writes = new Set<string>();
      const inserted: Array<{ table: string; row: Row }> = [];
      const patched = new Set<string>();
      const scheduled: unknown[] = [];
      let sequence = 0;
      const tableOf = (id: string) => Object.entries(snapshot).find(([, rows]) => rows.some((row) => row._id === id))?.[0];
      const findIn = (id: string) => Object.values(snapshot).flat().find((row) => row._id === id);
      const db = {
        normalizeId: (table: string, id: string) => (snapshot[table] ?? []).some((row) => row._id === id) ? id : null,
        get: async (id: string) => { reads.add(`doc:${id}`); return structuredClone(findIn(id) ?? null); },
        insert: async (table: string, value: Row) => {
          const id = value._id ?? `${table}-${startSeq}-${attempt}-${++sequence}`;
          const row = structuredClone({ ...value, _id: id, _creationTime: Date.now() });
          (snapshot[table] ??= []).push(row);
          inserted.push({ table, row });
          writes.add(`table:${table}`);
          return id;
        },
        patch: async (id: string, patch: Row) => {
          const row = findIn(id);
          if (!row) throw new Error(`Missing fixture row ${id}`);
          reads.add(`doc:${id}`);
          for (const [key, value] of Object.entries(structuredClone(patch))) {
            if (value === undefined) delete row[key]; else row[key] = value;
          }
          patched.add(id);
          writes.add(`doc:${id}`);
          const table = tableOf(id);
          if (table) writes.add(`table:${table}`);
        },
        query: (table: string) => {
          reads.add(`table:${table}`);
          let rows = [...(snapshot[table] ?? [])];
          const query: any = {
            withIndex: (_name: string, select?: (q: any) => unknown) => {
              const predicates: Array<[string, unknown]> = [];
              const index: any = { eq: (field: string, value: unknown) => { predicates.push([field, value]); return index; } };
              select?.(index);
              rows = rows.filter((row) => predicates.every(([field, value]) => row[field] === value));
              return query;
            },
            order: () => query,
            first: async () => structuredClone(rows[0] ?? null),
            unique: async () => structuredClone(rows[0] ?? null),
            collect: async () => structuredClone(rows),
            take: async (count: number) => structuredClone(rows.slice(0, count)),
            [Symbol.asyncIterator]: async function* () { yield* structuredClone(rows); },
          };
          return query;
        },
      };
      const ctx = {
        db,
        runMutation: async () => undefined,
        scheduler: { runAfter: async (...args: unknown[]) => { scheduled.push(args); }, runAt: async () => undefined },
      };
      const result = await handler(ctx);
      // Commit is synchronous (no await between validation and apply): a serial point, like Convex's.
      const conflicting = this.log.some((entry) => entry.seq > startSeq && [...entry.writes].some((key) => reads.has(key)));
      if (conflicting) { this.conflicts++; continue; }
      for (const { table, row } of inserted) (this.tables[table] ??= []).push(row);
      for (const id of patched) {
        const shared = this.find(id);
        const next = findIn(id);
        if (shared && next && shared !== next) { for (const key of Object.keys(shared)) delete shared[key]; Object.assign(shared, next); }
      }
      this.log.push({ seq: ++this.seq, writes });
      this.commits++;
      this.scheduled.push(...scheduled);
      return result;
    }
    throw new Error("Transaction exceeded its OCC retry budget");
  }
}
