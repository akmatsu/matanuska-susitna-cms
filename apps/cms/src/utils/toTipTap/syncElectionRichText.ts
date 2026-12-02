import { Prisma } from '@prisma/client';
import type {
  BaseListTypeInfo,
  KeystoneContextFromListTypeInfo,
} from '@keystone-6/core/types';
import type { CommonContext } from '../../controllers/types';
import { logger } from '../../configs/logger';
import { markdownToTipTapJson } from './markdownToTipTapJson';

// The Laravel CMS (web-cms#42) added nullable jsonb columns next to these
// markdown columns. Keystone's schema does not know about the new columns, so
// they are written with raw SQL. Each entry maps a markdown column to its
// JSON column.
const ELECTION_COLUMNS = {
  body: 'content',
  voterInfoBody: 'voterInfoContent',
  absenteeVotingBody: 'absenteeVotingContent',
  candidateBody: 'candidateContent',
  electionOfficialBody: 'electionOfficialContent',
  officesToBeFilled: 'officesToBeFilledContent',
} as const;

/**
 * The only tables and columns this module writes. Table and column names
 * are put into SQL as identifiers, so they must only ever come from here.
 */
export const RICH_TEXT_TABLES = {
  Election: { intId: false, columns: ELECTION_COLUMNS },
  ElectionDraft: { intId: false, columns: ELECTION_COLUMNS },
  ElectionVersion: { intId: false, columns: ELECTION_COLUMNS },
  ElectionsPage: {
    intId: true,
    columns: {
      howElectionsWork: 'howElectionsWorkContent',
      pollingPlaceBody: 'pollingPlaceContent',
    },
  },
  Proposition: { intId: false, columns: { description: 'descriptionContent' } },
} as const satisfies Record<
  string,
  { intId: boolean; columns: Record<string, string> }
>;

export type RichTextTable = keyof typeof RICH_TEXT_TABLES;

// Keystone types item ids as `{ toString(): string }`.
type Id = { toString(): string };

export type RichTextRow = { id: Id } & Record<string, Id | string | null>;

type Context =
  | CommonContext
  | KeystoneContextFromListTypeInfo<BaseListTypeInfo>;

export function isRichTextTable(table: string): table is RichTextTable {
  return Object.hasOwn(RICH_TEXT_TABLES, table);
}

const ident = (name: string) => Prisma.raw(`"${name}"`);

function idValue(table: RichTextTable, id: Id) {
  return RICH_TEXT_TABLES[table].intId ? Number(id.toString()) : id.toString();
}

function markdownColumns(table: RichTextTable) {
  return Object.keys(RICH_TEXT_TABLES[table].columns);
}

/** Builds a query that reads `id` and the markdown columns of a table. */
export function selectMarkdownSql(table: RichTextTable) {
  const columns = ['id', ...markdownColumns(table)].map(ident);
  return Prisma.sql`SELECT ${Prisma.join(columns)} FROM ${ident(table)}`;
}

/**
 * Builds an UPDATE that sets each JSON column from its markdown column. An
 * empty or null markdown value sets null.
 *
 * The row is only written if its markdown is still what `row` holds. If it
 * changed in the meantime, the save that changed it runs its own sync.
 *
 * With `onlyFillNulls`, a JSON column that already has a value is kept.
 */
export async function buildRichTextUpdateSql(
  table: RichTextTable,
  row: RichTextRow,
  { onlyFillNulls = false } = {},
) {
  const { columns } = RICH_TEXT_TABLES[table];

  const sets: Prisma.Sql[] = [];
  const unchanged: Prisma.Sql[] = [];
  for (const [mdColumn, jsonColumn] of Object.entries(columns)) {
    const markdown = row[mdColumn] as string | null;
    const json = markdown
      ? JSON.stringify(await markdownToTipTapJson(markdown))
      : null;
    const value = onlyFillNulls
      ? Prisma.sql`COALESCE(${ident(jsonColumn)}, ${json}::jsonb)`
      : Prisma.sql`${json}::jsonb`;

    sets.push(Prisma.sql`${ident(jsonColumn)} = ${value}`);
    unchanged.push(
      Prisma.sql`${ident(mdColumn)} IS NOT DISTINCT FROM ${markdown}`,
    );
  }

  return Prisma.sql`UPDATE ${ident(table)} SET ${Prisma.join(sets)} WHERE "id" = ${idValue(table, row.id)} AND ${Prisma.join(unchanged, ' AND ')}`;
}

/**
 * Writes the Laravel JSON columns of one row from its markdown columns.
 * Does nothing for a table that is not in {@link RICH_TEXT_TABLES}.
 *
 * Errors are only logged, never thrown, so a Keystone save still works when
 * the JSON columns do not exist yet (before the Laravel migration runs).
 */
export async function syncElectionRichText(
  table: string,
  id: Id,
  context: Context,
) {
  if (!isRichTextTable(table)) return;

  try {
    const prisma = context.sudo().prisma;
    const [row] = (await prisma.$queryRaw(
      Prisma.sql`${selectMarkdownSql(table)} WHERE "id" = ${idValue(table, id)}`,
    )) as RichTextRow[];
    if (!row) return;

    await prisma.$executeRaw(await buildRichTextUpdateSql(table, row));
  } catch (error) {
    logger.error(error, `Error syncing ${table} rich text for ${id}`);
  }
}

/** List afterOperation hook that runs {@link syncElectionRichText}. */
export async function syncElectionRichTextHook({
  operation,
  listKey,
  item,
  context,
}: {
  operation: 'create' | 'update' | 'delete';
  listKey: string;
  item?: { id: Id } | null;
  context: Context;
}) {
  if (operation !== 'create' && operation !== 'update') return;
  if (!item) return;
  await syncElectionRichText(listKey, item.id, context);
}
