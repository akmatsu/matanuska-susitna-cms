import 'dotenv/config';
import * as PrismaModule from '.prisma/client';
import config from '../keystone';
import { getContext } from '@keystone-6/core/context';
import { logger } from '../src/configs/logger';
import {
  buildRichTextUpdateSql,
  RICH_TEXT_TABLES,
  RichTextRow,
  RichTextTable,
  selectMarkdownSql,
} from '../src/utils/toTipTap/syncElectionRichText';

/**
 * One-off backfill of the Laravel CMS rich text (TipTap JSON) columns on
 * the election tables, from their markdown columns (web-cms#42).
 *
 * The Laravel CMS added these JSON columns. After that, Keystone keeps them
 * in sync on every save (src/utils/toTipTap/syncElectionRichText.ts). Rows
 * that were not saved since then still have null JSON, and Filament keeps
 * those fields locked. This script fills them in.
 *
 * Run it after the web-cms deploy that adds the columns.
 *
 * What it does, for every row of every table in RICH_TEXT_TABLES:
 * - Converts each markdown column with the same converter the save hook
 *   uses. Empty markdown stays null.
 * - Fills each JSON column that is still null. A JSON column that already
 *   has a value is kept, so a re-run never overwrites newer edits.
 *
 * Safety:
 * - It writes with raw SQL, so no Keystone hooks run. That means no new
 *   versions, no TypeSense updates, and no change to `updatedAt`.
 * - It only writes a row if its markdown is unchanged since it was read.
 *   If an editor saves during the run, the save hook syncs that row and
 *   the script skips it.
 *
 * Usage:
 *   npx tsx scripts/backfillElectionRichText.ts            # dry run, no writes
 *   npx tsx scripts/backfillElectionRichText.ts --execute  # applies changes
 */

type TableResult = {
  table: string;
  rows: number;
  updated: number;
  skipped: number;
  failed: { id: string; error: string }[];
  tableError?: string;
};

async function backfillTable(
  prisma: ReturnType<typeof createSudoContext>['prisma'],
  table: RichTextTable,
  execute: boolean,
): Promise<TableResult> {
  const result: TableResult = {
    table,
    rows: 0,
    updated: 0,
    skipped: 0,
    failed: [],
  };

  const rows = (await prisma.$queryRaw(
    selectMarkdownSql(table),
  )) as RichTextRow[];
  result.rows = rows.length;

  for (const row of rows) {
    try {
      // Building the query runs the converter, so a dry run still finds
      // markdown that fails to convert.
      const sql = await buildRichTextUpdateSql(table, row, {
        onlyFillNulls: true,
      });

      if (!execute) {
        result.updated++;
        continue;
      }

      const count = await prisma.$executeRaw(sql);
      if (count === 1) result.updated++;
      else result.skipped++;
    } catch (error) {
      result.failed.push({
        id: row.id.toString(),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return result;
}

function createSudoContext() {
  return getContext(config, PrismaModule).sudo();
}

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = createSudoContext().prisma;

  const results: TableResult[] = [];
  for (const table of Object.keys(RICH_TEXT_TABLES) as RichTextTable[]) {
    try {
      results.push(await backfillTable(prisma, table, execute));
    } catch (error) {
      // A whole table failing (for example, a missing column) should not
      // stop the other tables, but it must still fail the run.
      results.push({
        table,
        rows: 0,
        updated: 0,
        skipped: 0,
        failed: [],
        tableError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const updatedLabel = execute ? 'Updated' : 'Would update';
  console.log(
    `\n${execute ? 'EXECUTED' : 'DRY RUN'}: election rich text backfill\n`,
  );
  console.table(
    results.map((r) => ({
      Table: r.table,
      Rows: r.rows,
      [updatedLabel]: r.updated,
      'Skipped (changed meanwhile)': r.skipped,
      Failed: r.tableError ? 'TABLE ERROR' : r.failed.length,
    })),
  );

  for (const r of results) {
    if (r.tableError) console.log(`\n${r.table}: ${r.tableError}`);
    for (const f of r.failed) {
      console.log(`  ${r.table} [${f.id}]: ${f.error}`);
    }
  }

  if (!execute) {
    console.log(
      '\nThis was a dry run. No changes were written. Re-run with --execute to apply.',
    );
  }

  const hasFailures = results.some((r) => r.tableError || r.failed.length > 0);
  process.exit(hasFailures ? 1 : 0);
}

main().catch((error) => {
  logger.error(error, 'Election rich text backfill failed');
  console.error(error);
  process.exit(1);
});
