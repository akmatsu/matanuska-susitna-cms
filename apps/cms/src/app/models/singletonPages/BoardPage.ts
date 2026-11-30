import { list } from '@keystone-6/core';
import { elevatedOperationAccess, isContentManager } from '../../access';
import { blueHarvestImage } from '../../../components/customFields/blueHarvestImage';
import {
  contacts,
  docDelete,
  owner,
  timestamps,
  titleAndDescription,
  typesenseUpsert,
} from '../../fieldUtils';
import { customText } from '../../../components/customFields/Markdown';
import { relationship } from '@keystone-6/core/fields';
import { logger } from '../../../configs/logger';
import { markdownToTipTapJson } from '../../../utils/toTipTap/markdownToTipTapJson';

const BoardPage = list({
  isSingleton: true,
  access: {
    operation: elevatedOperationAccess,
  },
  ui: {
    isHidden: async (args) => !(await isContentManager(args)),
  },
  fields: {
    heroImage: blueHarvestImage(),
    ...titleAndDescription(),
    owner,
    body: customText(),

    actions: relationship({
      ref: 'InternalLink',
      many: true,
      ui: {
        itemView: {
          fieldPosition: 'sidebar',
        },
        displayMode: 'cards',
        cardFields: ['label', 'item'],
        inlineCreate: { fields: ['label', 'selectItem'] },
        inlineEdit: { fields: ['label', 'selectItem'] },
        inlineConnect: false,
      },
    }),

    documents: relationship({
      ref: 'Document',
      many: true,
      ui: {
        displayMode: 'cards',
        inlineConnect: true,
        cardFields: ['title', 'description', 'file', 'tags'],
        inlineCreate: { fields: ['title', 'description', 'file', 'tags'] },
        inlineEdit: { fields: ['title', 'description', 'file', 'tags'] },
      },
    }),

    // newDocuments: documentRelationshipMany(),

    vacancyReport: relationship({
      ref: 'Document',
      many: false,
      ui: {
        displayMode: 'cards',
        inlineConnect: true,
        cardFields: ['title', 'description', 'file', 'tags'],
        inlineCreate: { fields: ['title', 'description', 'file', 'tags'] },
        inlineEdit: { fields: ['title', 'description', 'file', 'tags'] },
      },
    }),

    applicationForm: relationship({
      ref: 'Document',
      many: false,
      ui: {
        displayMode: 'cards',
        inlineConnect: true,
        cardFields: ['title', 'description', 'file', 'tags'],
        inlineCreate: { fields: ['title', 'description', 'file', 'tags'] },
        inlineEdit: { fields: ['title', 'description', 'file', 'tags'] },
      },
    }),
    ParliTrainingLink: relationship({
      ref: 'ExternalLink',
      ui: {
        displayMode: 'cards',
        inlineConnect: true,
        cardFields: ['label', 'url'],
        inlineCreate: { fields: ['label', 'url'] },
        inlineEdit: { fields: ['label', 'url'] },
      },
    }),
    contacts: contacts(),

    ...timestamps,
  },
  hooks: {
    async beforeOperation(args) {
      try {
        docDelete(`${args.item?.id.toString()}-boards`);
      } catch (err) {
        logger.error(err, 'Error deleting boards page typesense document');
      }
    },

    async afterOperation(args) {
      typesenseUpsert({
        listNameSingular: 'boardPage',
        opArgs: args,
        typeOverride: 'Topic',
        appendId: '-boards',
        isSingleton: true,
      });

      if (args.operation !== 'create' && args.operation !== 'update') return;

      // BoardPage has no `content` field in Keystone's schema. The Laravel CMS
      // added the column, so write it with raw SQL, like basePage's body hook
      // writes `content` for every other page. An empty body sets null so the
      // Laravel CMS never shows stale text. Errors are only logged, so a save
      // still works when the column does not exist yet.
      try {
        const markdown = args.item?.body as string | null | undefined;
        const json = markdown
          ? JSON.stringify(await markdownToTipTapJson(markdown))
          : null;
        await args.context.sudo().prisma
          .$executeRaw`UPDATE "BoardPage" SET "content" = ${json}::jsonb WHERE "id" = ${Number(args.item?.id)}`;
      } catch (err) {
        logger.error(err, 'Error updating BoardPage content');
      }
    },
  },
});

export default BoardPage;
