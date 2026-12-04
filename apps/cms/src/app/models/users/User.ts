import { list } from '@keystone-6/core';
import { password, relationship, select, text } from '@keystone-6/core/fields';
import { timestamps } from '../../fieldUtils';
import { isAdmin, ROLES } from '../../access/roles';
import { internalMaxOperationAccess } from '../../access';

export const User = list({
  access: {
    operation: internalMaxOperationAccess,
  },

  ui: {
    hideCreate: async (args) => !(await isAdmin(args)),
    isHidden: async (args) => !(await isAdmin(args)),
  },
  fields: {
    authId: text({
      isIndexed: 'unique',
      defaultValue: null,
      ui: {
        itemView: { fieldMode: 'read' },
        createView: { fieldMode: 'hidden' },
        listView: { fieldMode: 'hidden' },
      },
      db: {
        isNullable: true,
      },
    }),
    name: text({ validation: { isRequired: true } }),
    email: text({
      validation: { isRequired: false },
      isIndexed: 'unique',
      hooks: {
        // Emails are always saved in lowercase, the same as the Laravel CMS.
        resolveInput: ({ resolvedData, fieldKey }) => {
          const email = resolvedData[fieldKey];
          return typeof email === 'string' ? email.toLowerCase() : email;
        },
        // The unique index is case-sensitive, so it lets "Jane@x.com" in
        // next to "jane@x.com". Older rows can still have capital letters,
        // and sign-in matches emails ignoring case, so a second row like
        // that is a duplicate user.
        validate: async ({
          operation,
          resolvedData,
          item,
          context,
          addValidationError,
        }) => {
          const email = resolvedData?.email;
          if (operation === 'delete' || typeof email !== 'string' || !email) {
            return;
          }

          const taken = await context.sudo().db.User.count({
            where: {
              AND: [
                { email: { equals: email, mode: 'insensitive' } },
                ...(item ? [{ id: { not: { equals: item.id } } }] : []),
              ],
            },
          });

          if (taken > 0) {
            addValidationError('Another user already has this email address.');
          }
        },
      },
    }),
    password: password({
      validation: { isRequired: false },
      db: { isNullable: true },
    }),

    role: select({
      type: 'integer',
      options: [
        {
          label: 'Admin',
          value: ROLES.ADMIN,
        },
        {
          label: 'Content Manager',
          value: ROLES.CONTENT_MANAGER,
        },
        {
          label: 'Contributor',
          value: ROLES.CONTRIBUTOR,
        },
        {
          label: 'Collaborator',
          value: ROLES.COLLABORATOR,
        },
      ],
      defaultValue: ROLES.COLLABORATOR,
    }),
    groups: relationship({
      ref: 'UserGroup.users',
      many: true,
      ui: {
        itemView: {
          fieldPosition: 'sidebar',
        },
      },
    }),

    ...timestamps,
  },
});
