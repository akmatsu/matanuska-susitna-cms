import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { markdownToTipTapJson } from './markdownToTipTapJson';

// Run with: pnpm --filter=cms test

/**
 * Converts markdown and returns plain JSON, the same value the sync code
 * stores. TipTap builds `attrs` with a null prototype, which strict
 * deep-equal treats as different from a plain object.
 */
async function convert(markdown: string): Promise<any> {
  return JSON.parse(JSON.stringify(await markdownToTipTapJson(markdown)));
}

/** Joins the text of a TipTap paragraph or heading. */
const textOf = (node: any): string =>
  (node.content ?? []).map((child: any) => child.text ?? '').join('');

/** Converts markdown and returns the text of each top-level block. */
async function blocks(markdown: string) {
  const doc = await convert(markdown);
  return doc.content.map((node: any) => ({
    type: node.type,
    text: textOf(node),
  }));
}

// Output of the converter before the unknown-directive fix. Every handled
// directive must still convert exactly like this.
const HANDLED_DIRECTIVES: Record<string, { markdown: string; json: unknown }> =
  {
    callout: {
      markdown: ':::calloutBlock{color="blue"}\nPay **online** today.\n:::',
      json: {
        type: 'doc',
        content: [
          {
            type: 'calloutBlock',
            attrs: { color: 'blue' },
            content: [
              {
                type: 'paragraph',
                attrs: { textAlign: null },
                content: [
                  { type: 'text', text: 'Pay ' },
                  { type: 'text', marks: [{ type: 'bold' }], text: 'online' },
                  { type: 'text', text: ' today.' },
                ],
              },
            ],
          },
        ],
      },
    },
    columns: {
      markdown:
        '::::columns{count="2"}\n:::column\nLeft\n:::\n:::column\nRight\n:::\n::::',
      json: {
        type: 'doc',
        content: [
          {
            type: 'columnWrapper',
            attrs: { count: 2 },
            content: [
              {
                type: 'column',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'Left' }],
                  },
                ],
              },
              {
                type: 'column',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'Right' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    steps: {
      markdown:
        '::::process{order="2" spread="true"}\n:::step{label="Step" listType="step"}\nApply\n:::\n:::step\nWait\n:::\n::::',
      json: {
        type: 'doc',
        content: [
          {
            type: 'stepList',
            content: [
              {
                type: 'step',
                attrs: { label: 'Step', listType: 'step' },
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'Apply' }],
                  },
                ],
              },
              {
                type: 'step',
                attrs: { label: 'st.', listType: 'step' },
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'Wait' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    textAlign: {
      markdown: ':::textAlign{align="center"}\n# Title\n\nCentered text\n:::',
      json: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { textAlign: 'center', level: 1 },
            content: [{ type: 'text', text: 'Title' }],
          },
          {
            type: 'paragraph',
            attrs: { textAlign: 'center' },
            content: [{ type: 'text', text: 'Centered text' }],
          },
        ],
      },
    },
    docCollectionKebab: {
      markdown: '::doc-collection{collectionId="abc" collectionTitle="Forms"}',
      json: {
        type: 'doc',
        content: [
          {
            type: 'docCollection',
            attrs: { collectionId: 'abc', collectionTitle: 'Forms' },
          },
        ],
      },
    },
    docCollectionCamel: {
      markdown: '::docCollection{id="abc" title="Forms"}',
      json: {
        type: 'doc',
        content: [
          {
            type: 'docCollection',
            attrs: { collectionId: 'abc', collectionTitle: 'Forms' },
          },
        ],
      },
    },
    iframe: {
      markdown:
        '::iframe{src="https://www.youtube.com/embed/x" title="Video" width="560" height="315" allowfullscreen=false}',
      json: {
        type: 'doc',
        content: [
          {
            type: 'iframe',
            attrs: {
              src: 'https://www.youtube.com/embed/x',
              title: 'Video',
              width: '560',
              height: '315',
              allow: null,
              allowfullscreen: false,
            },
          },
        ],
      },
    },
    internalLink: {
      markdown:
        'Go :internal-link[Pay a bill]{list="Service" itemId="abc" style="button" color="primary"} now.',
      json: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { textAlign: null },
            content: [
              { type: 'text', text: 'Go ' },
              {
                type: 'text',
                marks: [
                  {
                    type: 'dynamicLink',
                    attrs: {
                      modelType: 'Service',
                      modelId: 'abc',
                      variant: 'button',
                      color: 'primary',
                    },
                  },
                ],
                text: 'Pay a bill',
              },
              { type: 'text', text: ' now.' },
            ],
          },
        ],
      },
    },
    imageRatio: {
      markdown: '![1.5](https://example.com/a.png)',
      json: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { textAlign: 'center' },
            content: [
              {
                type: 'image',
                attrs: {
                  src: 'https://example.com/a.png',
                  alt: '',
                  title: null,
                  width: null,
                  height: '150%',
                },
              },
            ],
          },
        ],
      },
    },
    plain: {
      markdown:
        '# Heading\n\nSome **bold**, _em_, [link](https://example.com:8080/x).\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |',
      json: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { textAlign: null, level: 1 },
            content: [{ type: 'text', text: 'Heading' }],
          },
          {
            type: 'paragraph',
            attrs: { textAlign: null },
            content: [
              { type: 'text', text: 'Some ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
              { type: 'text', text: ', ' },
              { type: 'text', marks: [{ type: 'italic' }], text: 'em' },
              { type: 'text', text: ', ' },
              {
                type: 'text',
                marks: [
                  {
                    type: 'link',
                    attrs: {
                      href: 'https://example.com:8080/x',
                      target: '_blank',
                      rel: 'noopener noreferrer nofollow',
                      class: null,
                      title: null,
                    },
                  },
                ],
                text: 'link',
              },
              { type: 'text', text: '.' },
            ],
          },
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'one' }],
                  },
                ],
              },
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { textAlign: null },
                    content: [{ type: 'text', text: 'two' }],
                  },
                ],
              },
            ],
          },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableHeader',
                    attrs: {
                      colspan: 1,
                      rowspan: 1,
                      colwidth: null,
                      align: null,
                    },
                    content: [
                      {
                        type: 'paragraph',
                        attrs: { textAlign: null },
                        content: [{ type: 'text', text: 'a' }],
                      },
                    ],
                  },
                  {
                    type: 'tableHeader',
                    attrs: {
                      colspan: 1,
                      rowspan: 1,
                      colwidth: null,
                      align: null,
                    },
                    content: [
                      {
                        type: 'paragraph',
                        attrs: { textAlign: null },
                        content: [{ type: 'text', text: 'b' }],
                      },
                    ],
                  },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    attrs: {
                      colspan: 1,
                      rowspan: 1,
                      colwidth: null,
                      align: null,
                    },
                    content: [
                      {
                        type: 'paragraph',
                        attrs: { textAlign: null },
                        content: [{ type: 'text', text: '1' }],
                      },
                    ],
                  },
                  {
                    type: 'tableCell',
                    attrs: {
                      colspan: 1,
                      rowspan: 1,
                      colwidth: null,
                      align: null,
                    },
                    content: [
                      {
                        type: 'paragraph',
                        attrs: { textAlign: null },
                        content: [{ type: 'text', text: '2' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };

describe('markdownToTipTapJson', () => {
  describe('keeps text that looks like a directive', () => {
    const cases = [
      'time 10:30 today',
      'ratio 1:2:3',
      '2026-12-02T17:08:29.640Z',
      'Open 4:00pm to 11:30am, see A:10 and 1:18.',
      'see :foo[bar]{x="1"} here',
    ];

    for (const text of cases) {
      it(`"${text}" stays one paragraph`, async () => {
        assert.deepEqual(await blocks(text), [{ type: 'paragraph', text }]);
      });
    }

    it('keeps marks around the restored text', async () => {
      const doc = await convert('Polls open **7:00am**.');
      assert.deepEqual(doc.content[0].content, [
        { type: 'text', text: 'Polls open ' },
        { type: 'text', marks: [{ type: 'bold' }], text: '7:00am' },
        { type: 'text', text: '.' },
      ]);
    });

    it('restores an unknown leaf directive as a paragraph', async () => {
      assert.deepEqual(await blocks('Before\n\n::note{a="b"}\n\nAfter'), [
        { type: 'paragraph', text: 'Before' },
        { type: 'paragraph', text: '::note{a="b"}' },
        { type: 'paragraph', text: 'After' },
      ]);
    });

    it('restores an unknown container and keeps its markdown', async () => {
      assert.deepEqual(
        await blocks(':::note[Heads up]{a="b"}\nInner at 9:15\n\n## Sub\n:::'),
        [
          { type: 'paragraph', text: ':::note[Heads up]{a="b"}' },
          { type: 'paragraph', text: 'Inner at 9:15' },
          { type: 'heading', text: 'Sub' },
          { type: 'paragraph', text: ':::' },
        ],
      );
    });

    it('restores an unclosed unknown container', async () => {
      assert.deepEqual(await blocks(':::note\nInner'), [
        { type: 'paragraph', text: ':::note' },
        { type: 'paragraph', text: 'Inner' },
      ]);
    });

    it('restores text inside a handled directive', async () => {
      const doc = await convert(
        ':::calloutBlock{color="blue"}\nOpen at 10:30\n:::',
      );
      assert.equal(doc.content[0].type, 'calloutBlock');
      assert.equal(textOf(doc.content[0].content[0]), 'Open at 10:30');
    });
  });

  describe('converts handled directives as before', () => {
    for (const [name, { markdown, json }] of Object.entries(
      HANDLED_DIRECTIVES,
    )) {
      it(name, async () => {
        assert.deepEqual(await convert(markdown), json);
      });
    }
  });
});
