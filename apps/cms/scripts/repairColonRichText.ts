import 'dotenv/config';
import * as PrismaModule from '.prisma/client';
import config from '../keystone';
import { getContext } from '@keystone-6/core/context';
import { logger } from '../src/configs/logger';
import { markdownToTipTapJson } from '../src/utils/toTipTap/markdownToTipTapJson';

/**
 * One-off repair of rich text (TipTap JSON) that lost text next to a colon.
 *
 * The markdown converter used to drop text like ":30" in "10:30" or ":2" in
 * "1:2", because it read it as a markdown directive. That is fixed in
 * src/utils/toTipTap/unknownDirectives.ts. This script re-converts the JSON
 * that was written before the fix.
 *
 * Which columns it repairs: a JSON column is "lossy" when its markdown column
 * has more "x:y" matches (a letter or digit, a colon, a letter or digit) than
 * the JSON does. Only lossy columns are re-converted. Every other column is
 * left alone, because its JSON may have been written by the Laravel CMS, and
 * converting the markdown again would drop anything only that editor writes.
 * A NULL JSON column is also left alone; the backfill scripts fill those.
 *
 * It covers every page type with its Draft and Version tables, BoardPage,
 * LandingPage, and the election tables. Tables whose JSON columns don't
 * exist yet (for example, the election columns before the Laravel migration
 * runs) are reported and skipped.
 *
 * Safety:
 * - It writes with raw SQL, so no Keystone hooks run. That means no new
 *   versions, no TypeSense updates, and no change to `updatedAt`.
 * - It only writes a row if its markdown and JSON are unchanged since it was
 *   read. If someone saves the row during the run, the row is skipped.
 * - It only writes when the new JSON keeps every "x:y" match. A row where it
 *   still wouldn't is reported as "still lossy" and not written.
 *
 * Usage:
 *   npx tsx scripts/repairColonRichText.ts            # dry run, no writes
 *   npx tsx scripts/repairColonRichText.ts --execute  # applies changes
 */

const { Prisma } = PrismaModule;

const PAGE_TYPES = [
  'AssemblyDistrict',
  'Board',
  'Community',
  'Event',
  'Facility',
  'OrgUnit',
  'Park',
  'Plan',
  'Policy',
  'Post',
  'PublicNotice',
  'Service',
  'Topic',
  'Trail',
];

const BODY_TO_CONTENT = { body: 'content' };

// Laravel CMS columns for elections (web-cms#42). Each maps a markdown
// column to its JSON column.
const ELECTION_COLUMNS = {
  body: 'content',
  voterInfoBody: 'voterInfoContent',
  absenteeVotingBody: 'absenteeVotingContent',
  candidateBody: 'candidateContent',
  electionOfficialBody: 'electionOfficialContent',
  officesToBeFilled: 'officesToBeFilledContent',
};

/**
 * Every table and column this script reads or writes. The names go into SQL
 * as identifiers, so they must only ever come from here.
 */
const TABLES: Record<string, Record<string, string>> = {
  ...Object.fromEntries(
    PAGE_TYPES.flatMap((type) =>
      ['', 'Draft', 'Version'].map((suffix) => [
        `${type}${suffix}`,
        BODY_TO_CONTENT,
      ]),
    ),
  ),
  BoardPage: BODY_TO_CONTENT,
  LandingPage: BODY_TO_CONTENT,
  Election: ELECTION_COLUMNS,
  ElectionDraft: ELECTION_COLUMNS,
  ElectionVersion: ELECTION_COLUMNS,
  ElectionsPage: {
    howElectionsWork: 'howElectionsWorkContent',
    pollingPlaceBody: 'pollingPlaceContent',
  },
  Proposition: { description: 'descriptionContent' },
};

const COLON_PATTERN = '[A-Za-z0-9]:[A-Za-z0-9]';
const COLON_REGEX = new RegExp(COLON_PATTERN, 'g');

const countColons = (text: string) => text.match(COLON_REGEX)?.length ?? 0;

const ident = (name: string) => Prisma.raw(`"${name}"`);

type Row = { id: string | number; title: string | null } & Record<
  string,
  unknown
>;

type Repair = {
  id: string | number;
  title: string | null;
  column: string;
  markdownMatches: number;
  jsonMatches: number;
  newMatches: number;
  status: 'repaired' | 'would repair' | 'skipped' | 'still lossy' | 'failed';
  error?: string;
};

type TableResult = {
  table: string;
  repairs: Repair[];
  missingColumns?: string[];
  tableError?: string;
};

type SudoPrisma = ReturnType<typeof createSudoContext>['prisma'];

function createSudoContext() {
  return getContext(config, PrismaModule).sudo();
}

async function missingColumns(prisma: SudoPrisma, table: string) {
  const wanted = ['title', ...Object.entries(TABLES[table]).flat()];
  const rows = (await prisma.$queryRaw`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = ${table}
  `) as { column_name: string }[];
  const present = new Set(rows.map((r) => r.column_name));
  return wanted.filter((column) => !present.has(column));
}

async function repairTable(
  prisma: SudoPrisma,
  table: string,
  execute: boolean,
): Promise<TableResult> {
  const result: TableResult = { table, repairs: [] };

  const missing = await missingColumns(prisma, table);
  if (missing.length > 0) {
    result.missingColumns = missing;
    return result;
  }

  const pairs = Object.entries(TABLES[table]);
  const columns = ['id', 'title', ...pairs.flat()].map(ident);
  // Narrow the read down in SQL first. The exact check runs below.
  const anyColon = pairs.map(
    ([md]) => Prisma.sql`${ident(md)} ~ ${COLON_PATTERN}`,
  );
  const rows = (await prisma.$queryRaw(
    Prisma.sql`SELECT ${Prisma.join(columns)} FROM ${ident(table)} WHERE ${Prisma.join(anyColon, ' OR ')} ORDER BY "id"`,
  )) as Row[];

  for (const row of rows) {
    for (const [mdColumn, jsonColumn] of pairs) {
      const markdown = row[mdColumn] as string | null;
      const json = row[jsonColumn];
      if (!markdown || json === null || json === undefined) continue;

      const markdownMatches = countColons(markdown);
      const jsonMatches = countColons(JSON.stringify(json));
      if (markdownMatches <= jsonMatches) continue;

      const repair: Repair = {
        id: row.id,
        title: row.title,
        column: jsonColumn,
        markdownMatches,
        jsonMatches,
        newMatches: 0,
        status: 'would repair',
      };
      result.repairs.push(repair);

      try {
        const fixed = JSON.stringify(await markdownToTipTapJson(markdown));
        repair.newMatches = countColons(fixed);
        if (repair.newMatches < markdownMatches) {
          repair.status = 'still lossy';
          continue;
        }
        if (!execute) continue;

        const count = await prisma.$executeRaw(
          Prisma.sql`UPDATE ${ident(table)} SET ${ident(jsonColumn)} = ${fixed}::jsonb
            WHERE "id" = ${row.id}
              AND ${ident(mdColumn)} = ${markdown}
              AND ${ident(jsonColumn)} = ${JSON.stringify(json)}::jsonb`,
        );
        repair.status = count === 1 ? 'repaired' : 'skipped';
      } catch (error) {
        repair.status = 'failed';
        repair.error = error instanceof Error ? error.message : String(error);
      }
    }
  }

  return result;
}

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = createSudoContext().prisma;

  const results: TableResult[] = [];
  for (const table of Object.keys(TABLES)) {
    try {
      results.push(await repairTable(prisma, table, execute));
    } catch (error) {
      // One table failing should not stop the others, but it must still fail
      // the run.
      results.push({
        table,
        repairs: [],
        tableError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  console.log(
    `\n${execute ? 'EXECUTED' : 'DRY RUN'}: repair of rich text that lost "x:y" text\n`,
  );

  const lossy = results.flatMap((r) =>
    r.repairs.map((repair) => ({ Table: r.table, ...repair })),
  );
  if (lossy.length > 0) {
    console.table(
      lossy.map((r) => ({
        Table: r.Table,
        Id: r.id,
        Title: r.title,
        Column: r.column,
        'x:y in markdown': r.markdownMatches,
        'x:y in JSON': r.jsonMatches,
        'x:y after fix': r.newMatches,
        Status: r.status,
      })),
    );
  } else {
    console.log('No lossy rows found.');
  }

  const byStatus = (status: Repair['status']) =>
    lossy.filter((r) => r.status === status).length;
  const rowsPerTable = results
    .filter((r) => r.repairs.length > 0)
    .map((r) => `${r.table} ${new Set(r.repairs.map((x) => x.id)).size}`);
  console.log(
    `\nTotal: ${lossy.length} lossy columns in ${rowsPerTable.length ? rowsPerTable.join(', ') : 'no tables'} (rows per table).`,
  );
  console.log(
    `${execute ? 'Repaired' : 'Would repair'}: ${byStatus(execute ? 'repaired' : 'would repair')}, ` +
      `skipped (changed meanwhile): ${byStatus('skipped')}, ` +
      `still lossy: ${byStatus('still lossy')}, failed: ${byStatus('failed')}`,
  );

  for (const r of results) {
    if (r.missingColumns) {
      console.log(
        `Skipped ${r.table}: missing columns ${r.missingColumns.join(', ')}`,
      );
    }
    if (r.tableError) console.log(`\n${r.table}: TABLE ERROR ${r.tableError}`);
    for (const f of r.repairs.filter((x) => x.error)) {
      console.log(`  ${r.table} [${f.id}] ${f.column}: ${f.error}`);
    }
  }

  if (!execute) {
    console.log(
      '\nThis was a dry run. No changes were written. Re-run with --execute to apply.',
    );
  }

  const hasFailures =
    byStatus('failed') > 0 ||
    byStatus('still lossy') > 0 ||
    results.some((r) => r.tableError);
  process.exit(hasFailures ? 1 : 0);
}

main().catch((error) => {
  logger.error(error, 'Colon rich text repair failed');
  console.error(error);
  process.exit(1);
});
