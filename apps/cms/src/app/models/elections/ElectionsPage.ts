import { group, list } from '@keystone-6/core';
import {
  generalOperationAccess,
  isElectionUser,
  isNotElectionUser,
} from '../../access';
import { blueHarvestImage } from '../../../components/customFields/blueHarvestImage';
import {
  docDelete,
  owner,
  tags,
  timestamps,
  titleAndDescription,
  typesenseUpsert,
  userGroups,
} from '../../fieldUtils';
import { customText } from '../../../components/customFields/Markdown';
import { checkbox, integer, relationship, text } from '@keystone-6/core/fields';
import { logger } from '../../../configs/logger';
import { syncElectionRichTextHook } from '../../../utils/toTipTap/syncElectionRichText';

export const EarlyVotingLocation = list({
  access: {
    operation: generalOperationAccess,
  },
  ui: {
    isHidden: true,
  },
  fields: {
    order: integer({
      defaultValue: 0,
      validation: { isRequired: true },
      isOrderable: true,
      isFilterable: true,
      ui: {
        description: 'Order of the early voting locations',
      },
    }),
    title: text({
      validation: { isRequired: true },
      ui: {
        description: 'Title of the early voting location',
      },
    }),
    address: relationship({
      ref: 'Location',
      many: false,
      ui: {
        displayMode: 'cards',
        cardFields: ['lineOne', 'lineTwo', 'city', 'state', 'zip'],
        inlineCreate: {
          fields: ['title', 'lineOne', 'lineTwo', 'city', 'state', 'zip'],
        },
        inlineEdit: {
          fields: ['lineOne', 'lineTwo', 'city', 'state', 'zip'],
        },
        inlineConnect: true,
        itemView: {
          fieldPosition: 'sidebar',
        },
      },
    }),
    hours: relationship({
      ref: 'OperatingHour',
      many: true,
      ui: {
        displayMode: 'cards',
        cardFields: ['day', 'open', 'close'],
        inlineCreate: {
          fields: ['day', 'open', 'close'],
        },
        inlineEdit: {
          fields: ['day', 'open', 'close'],
        },
      },
    }),
  },
});

const ElectionsPage = list({
  access: {
    operation: {
      query: () => true,
      create: isElectionUser,
      update: isElectionUser,
      delete: isElectionUser,
    },
    item: {
      update: isElectionUser,
      delete: isElectionUser,
      create: isElectionUser,
    },
  },
  isSingleton: true,
  ui: {
    isHidden: isNotElectionUser,
    hideCreate: isNotElectionUser,
  },
  fields: {
    heroImage: blueHarvestImage(),
    ...titleAndDescription(),
    howElectionsWork: customText(),
    owner,
    userGroups: userGroups(),
    tags: tags(),

    electionOfficialApplicationUrl: relationship({
      ref: 'ExternalLink',
      ui: {
        description: 'Link to web based election official application',
        displayMode: 'cards',
        cardFields: ['label', 'url'],
        inlineCreate: {
          fields: ['label', 'url'],
        },
        inlineConnect: true,
        inlineEdit: {
          fields: ['label', 'url'],
        },
      },
      many: false,
    }),

    ...group({
      label: 'Polling Places & Precincts',
      fields: {
        pollingPlacesLink: relationship({
          ref: 'InternalLink',
          ui: {
            displayMode: 'cards',
            cardFields: ['label', 'item'],
            inlineCreate: { fields: ['label', 'selectItem'] },
            inlineEdit: { fields: ['label', 'selectItem'] },
          },
          many: false,
        }),
        pollingPlaceBody: customText(),
      },
    }),

    stateElectionContact: relationship({
      ref: 'Contact',
      many: false,
      ui: {
        displayMode: 'cards',
        cardFields: ['name', 'title', 'phone', 'email'],
        inlineConnect: true,
        inlineCreate: {
          fields: ['name', 'title', 'phone', 'email'],
        },
      },
    }),

    boroughElectionContact: relationship({
      ref: 'Contact',
      many: false,
      ui: {
        displayMode: 'cards',
        cardFields: ['name', 'title', 'phone', 'email'],
        inlineConnect: true,
        inlineCreate: {
          fields: ['name', 'title', 'phone', 'email'],
        },
      },
    }),

    referendumProcessDocument: relationship({
      ref: 'Document',
      many: false,
      ui: {
        displayMode: 'cards',
        inlineConnect: true,
        cardFields: ['title', 'description', 'file', 'tags'],
        inlineCreate: {
          fields: ['title', 'description', 'file', 'tags'],
        },
        inlineEdit: { fields: ['title', 'description', 'file', 'tags'] },
      },
    }),

    hideEarlyVotingLocations: checkbox({
      defaultValue: false,

      ui: {
        description:
          'Toggle to hide or show the early voting locations on the frontend',
      },
    }),

    earlyVotingLocations: relationship({
      ref: 'EarlyVotingLocation',
      many: true,
      ui: {
        displayMode: 'cards',
        cardFields: ['order', 'title', 'address', 'hours'],
        inlineConnect: false,
        inlineEdit: {
          fields: ['order', 'title', 'address', 'hours'],
        },
        inlineCreate: {
          fields: ['order', 'title', 'address', 'hours'],
        },
      },
    }),

    ...timestamps,
  },
  hooks: {
    async beforeOperation(args) {
      try {
        docDelete(`${args.item?.id.toString()}-elections`);
      } catch (error) {
        logger.error(error, 'Error deleting elections page typesense document');
      }
    },
    async afterOperation(args) {
      typesenseUpsert({
        listNameSingular: 'electionsPage',
        opArgs: args,
        typeOverride: 'Topic',
        appendId: '-elections',
        isSingleton: true,
      });
      await syncElectionRichTextHook(args);
    },
  },
});

export default ElectionsPage;
