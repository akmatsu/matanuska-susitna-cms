import { singular } from 'pluralize';
import { capitalizeFirstLetter } from '.';
import { CommonContext } from '../controllers/types';
import { Prisma } from '@prisma/client';
import {
  BaseListTypeInfo,
  KeystoneContextFromListTypeInfo,
} from '@keystone-6/core/types';
import { relationalDisplayFields } from './typesense';
import v from 'voca';
import { syncElectionRichText } from './toTipTap/syncElectionRichText';

export type Mode = 'create' | 'update';
export type ModelDelegateKey = Uncapitalize<Prisma.ModelName>;
type MinimalFindUnique = (args: { where: any; select?: any }) => Promise<any>;
type MinimalUpdate = (args: { where: any; data: any }) => Promise<any>;
type DelegateWithFindUnique = {
  findUnique: MinimalFindUnique;
  update: MinimalUpdate;
  findMany: (args: { where?: any; select?: any }) => Promise<any[]>;
};

type Context =
  | CommonContext
  | KeystoneContextFromListTypeInfo<BaseListTypeInfo>;

export async function handleDraftPublish(
  list: string,
  id: string,
  context: Context,
) {
  const [modelKey, draftKey] = getModelKeys(list, 'draft');

  const draft = await getUpdatedData(draftKey, id, context);

  if (!draft) {
    throw new Error('Draft not found');
  }

  // A draft copies the original's unpublish date. If that date has passed,
  // keeping it would fail validation (unpublish date before publish date).
  // Clear it so publishing works. Lists that require an unpublish date then
  // get their default from the unpublishAt hook.
  const unpublishAtPassed =
    draft.unpublishAt && new Date(draft.unpublishAt) <= new Date();

  const published = await publishUpdatedDataDB(
    modelKey,
    draft,
    context,
    unpublishAtPassed ? { unpublishAt: null } : undefined,
  );

  if (!published) {
    throw new Error('Could not find original item');
  }

  await deleteItem(id, draftKey, context);

  return published;
}

/** Maps data fields from input to output, handling relations appropriately. */
export function mapDataFields(
  input: Record<string, any>,
  output: Record<string, any> = {},
  mode: Mode = 'create',
): Record<string, any> {
  const { ...rest } = input;

  Object.entries(rest).forEach(([k, v]) => {
    if (
      k.endsWith('Count') ||
      k === 'createdAt' ||
      k === 'updatedAt' ||
      k === '__typename' ||
      k === 'id'
    ) {
      return;
    }

    if (v === null) {
      return;
    }

    if (Array.isArray(v)) {
      const items = (v as Array<any>)
        .filter((i) => i && typeof i === 'object' && 'id' in i)
        .map((i: any) => ({ id: i.id }));

      output[k] = mode === 'update' ? { set: items } : { connect: items };
      return;
    }

    if (typeof v === 'object' && 'id' in v) {
      output[k] = { connect: { id: v.id } };
      return;
    }

    output[k] = v;
  });

  return output;
}

/** Fetches the updated data for an item by ID. Includes relations. */
export function getUpdatedData(
  modelKey: ModelDelegateKey,
  id: string,
  ctx: Context,
) {
  const delegate = ctx.sudo().prisma[
    modelKey
  ] as unknown as DelegateWithFindUnique;

  const select = buildSelectObject({
    key: modelKey,
    excludeFields: [
      'createdAt',
      'updatedAt',
      'slug',
      'status',
      'drafts',
      'versions',
      'currentVersion',
      'isLive',
    ],
  });

  return delegate.findUnique({
    where: { id },
    select,
  });
}

export async function getSearchDataMany(
  modelKey: ModelDelegateKey,
  ctx: Context,
) {
  const select = buildSelectObject({
    key: modelKey,
    mode: 'names',
    excludeFields: [
      'redirect',
      'heroImage',
      'createdAt',
      'updatedAt',
      'owner',
      'userGroups',
      'reviewDate',
      'currentVersion',
      'versions',
      'drafts',
      'calendarId',
      'calendarQueryString',
      'makeDrafts',
      'liveUrl',
      'type',
      'hours',
    ],
  });

  const delegate = ctx.sudo().prisma[
    modelKey
  ] as unknown as DelegateWithFindUnique;

  if (!delegate) console.log('No delegate!');

  return delegate.findMany({
    select,
    ...(select?.status ? { where: { status: 'published' } } : {}),
  });
}

export async function getSearchData(
  modelKey: ModelDelegateKey,
  id: string | number,
  ctx: Context,
) {
  const select = buildSelectObject({
    key: modelKey,
    mode: 'names',
    excludeFields: [
      'redirect',
      'heroImage',
      'createdAt',
      'updatedAt',
      'owner',
      'userGroups',
      'reviewDate',
      'currentVersion',
      'versions',
      'drafts',
      'calendarId',
      'calendarQueryString',
      'makeDrafts',
      'liveUrl',
      'type',
      'hours',
    ],
  });

  const delegate = ctx.sudo().prisma[
    modelKey
  ] as unknown as DelegateWithFindUnique;

  return delegate?.findUnique({
    where: { id },
    select,
  });
}

/** Creates a new copy of an item (for drafts or versions) */
export async function createNewCopy(
  modelKey: ModelDelegateKey,
  { id, title, ...data }: any,
  ctx: Context,
) {
  const delegate = ctx.sudo().prisma[modelKey] as unknown as {
    create: (args: { data: any }) => Promise<any>;
  };

  const copy = await delegate.create({
    data: mapDataFields(
      data,
      {
        title: `${title} --- ${new Date().toLocaleString()}`,
        original: { connect: { id } },
        publishAt: null,
        unpublishAt: null,
      },
      'create',
    ),
  });

  // This write skips Keystone hooks, so sync the Laravel JSON columns here.
  await syncElectionRichText(capitalizeFirstLetter(modelKey), copy.id, ctx);

  return copy;
}

interface PublishUpdateArgs {
  modelKey: ModelDelegateKey;
  data: any;
  ctx: Context;
  customData?: Record<string, any>;
}

type PublishUpdateFn = (
  modelKey: ModelDelegateKey,
  { title, original, ...data }: any,
  ctx: Context,
  customData?: Record<string, any>,
) => Promise<any>;

function buildPublishPayload(
  { title, original, ...data }: PublishUpdateArgs['data'],
  customData?: PublishUpdateArgs['customData'],
) {
  return {
    where: { id: original.id },
    data: {
      ...mapDataFields(data, {}, 'update'),
      // Set these after the draft data. The draft holds a copy of the
      // original's publishAt, which would otherwise win, so the publish
      // date would never update.
      title: title.split(' ---')[0],
      status: 'published',
      publishAt: new Date().toISOString(),
      ...customData,
    },
  } as const;
}

/**
 * Publishes updated data using the {@link https://keystonejs.com/docs/context/db-items | KeystoneJS DB Context API}.
 * This means it will execute any hooks defined on the list.
 */
export const publishUpdatedDataDB: PublishUpdateFn = (
  modelKey,
  data,
  ctx: Context,
  customData,
) => {
  const mk = capitalizeFirstLetter(modelKey) as keyof Context['db'];
  return ctx.sudo().db[mk].updateOne(buildPublishPayload(data, customData));
};

/**
 * Publishes the updated data by updating the original item with data from a draft/version.
 * Does not trigger hooks defined on the list
 */
export const publishUpdatedData: PublishUpdateFn = async (
  modelKey,
  data,
  ctx,
  customData,
) => {
  const delegate = ctx.sudo().prisma[
    modelKey
  ] as unknown as DelegateWithFindUnique;
  const published = await delegate.update(
    buildPublishPayload(data, customData),
  );

  // This write skips Keystone hooks, so sync the Laravel JSON columns here.
  await syncElectionRichText(
    capitalizeFirstLetter(modelKey),
    published.id,
    ctx,
  );

  return published;
};

function getPrismaModel(modelName: string) {
  return Prisma.dmmf.datamodel.models.find((m) => m.name === modelName);
}

function buildSelectObjectForRelationship(modelName: string) {
  const targetModel = getPrismaModel(modelName);
  if (!targetModel) return null;

  const preferredDisplayFields = relationalDisplayFields;

  const selectObj: Record<string, boolean> = {};
  targetModel.fields.forEach((field) => {
    if (preferredDisplayFields.includes(field.name)) {
      selectObj[field.name] = true;
    }
  });

  return selectObj;
}

/** Builds a select object for Prisma queries, excluding specified fields */
export function buildSelectObject({
  key,
  excludeFields = [],
  mode = 'ids',
}: {
  key: string;
  excludeFields?: string[];

  /**
   * defaults to 'ids'
   *
   * 'names' mode grabs textual information from related items.
   *
   * 'ids' mode only grabs IDs from related items.
   * */
  mode?: 'names' | 'ids';
}) {
  const modelName = capitalizeFirstLetter(key);
  const model = getPrismaModel(modelName);

  const selectObj: Record<
    string,
    boolean | { select: Record<string, boolean> }
  > = {};
  if (!model) return null;

  model.fields.forEach((field) => {
    const isVirtualOrMapped = field.name.startsWith('from_') || field.dbName;
    const isExcluded = excludeFields.includes(field.name);
    if (isVirtualOrMapped || isExcluded) return;

    // If field is not a relationship just select it.
    if (!field.relationName) {
      selectObj[field.name] = true;
      return;
    }

    if (mode === 'ids') {
      selectObj[field.name] = { select: { id: true } };
      return;
    }

    const relationSelect = buildSelectObjectForRelationship(field.type);
    if (!relationSelect) return;

    selectObj[field.name] = { select: relationSelect };
  });

  return selectObj;
}

export function deleteItem(
  id: string,
  modelKey: ModelDelegateKey,
  ctx: Context,
) {
  const delegate = ctx.sudo().prisma[modelKey] as unknown as {
    delete: (args: { where: any }) => Promise<any>;
  };

  return delegate.delete({
    where: { id },
  });
}

export function getModelKeys(list: string, type: 'draft' | 'version') {
  const modelKey = v.camelCase(singular(list)) as ModelDelegateKey;
  const key = type === 'draft' ? `${modelKey}Draft` : `${modelKey}Version`;

  return [modelKey, key as ModelDelegateKey];
}
