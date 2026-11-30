import { list } from '@keystone-6/core';
import { elevatedOperationAccess, isContentManager } from '../../access';
import { titleAndDescription } from '../../fieldUtils';
import { customText } from '../../../components/customFields/Markdown';
import { blueHarvestImage } from '../../../components/customFields/blueHarvestImage';
import { relationship } from '@keystone-6/core/fields';
import { logger } from '../../../configs/logger';
import { markdownToTipTapJson } from '../../../utils/toTipTap/markdownToTipTapJson';

const LandingPage = list({
  access: {
    operation: elevatedOperationAccess,
  },
  ui: {
    isHidden: async (args) => !(await isContentManager(args)),
  },
  fields: {
    heroImage: blueHarvestImage(),
    ...titleAndDescription(),
    body: customText(),
    highlights: relationship({
      ref: 'Highlight.landingPages',
      many: true,
    }),
  },
  hooks: {
    async afterOperation(args) {
      if (args.operation !== 'create' && args.operation !== 'update') return;

      // LandingPage has no `content` field in Keystone's schema. The Laravel CMS
      // added the column for its editor, so write it with raw SQL, like the
      // body hook in basePage writes `content` for other pages. An empty body
      // sets null. Errors are only logged, so a save still works when the
      // column does not exist yet.
      try {
        const markdown = args.item?.body as string | null | undefined;
        const json = markdown
          ? JSON.stringify(await markdownToTipTapJson(markdown))
          : null;
        await args.context.sudo().prisma
          .$executeRaw`UPDATE "LandingPage" SET "content" = ${json}::jsonb WHERE "id" = ${String(args.item?.id)}`;
      } catch (err) {
        logger.error(err, 'Error updating LandingPage content');
      }
    },
  },
});

export default {
  LandingPage,
};
