import { SKIP, visit } from 'unist-util-visit';

const DIRECTIVE_TYPES = new Set([
  'textDirective',
  'leafDirective',
  'containerDirective',
]);

const paragraph = (value: string) => ({
  type: 'paragraph',
  children: [{ type: 'text', value }],
});

/**
 * Turns every directive that no other plugin handled back into its original
 * markdown text.
 *
 * Why: remark-directive reads any `:name` as a directive. So plain text like
 * "10:30", "1:2:3", or "17:08:29" becomes a text directive. A directive that
 * no plugin handles is turned into an empty element, so that text was lost
 * and the paragraph was split in two.
 *
 * It must run after all the directive plugins. A plugin "handles" a
 * directive by setting `data.hName` on it (the textAlign plugin removes its
 * node instead, so this plugin never sees it).
 *
 * The text is copied from the source markdown by the node's position, so
 * the name, label, and attributes come back exactly as written.
 */
export function remarkUnknownDirectivesToText() {
  return (tree: any, file: { value: unknown }) => {
    const source = String(file.value);

    visit(tree, (node: any, index, parent: any) => {
      if (!DIRECTIVE_TYPES.has(node.type) || node.data?.hName) return;
      if (!parent || index === undefined) return;

      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (start === undefined || end === undefined) {
        // remark-parse always sets positions, so this means a plugin built a
        // directive node by hand. Without a position the text can't be
        // restored, and dropping it silently is the bug this plugin fixes.
        throw new Error(`Directive "${node.name}" has no source position`);
      }
      const text = source.slice(start, end);

      if (node.type === 'textDirective') {
        parent.children.splice(index, 1, { type: 'text', value: text });
        return [SKIP, index + 1];
      }

      if (node.type === 'leafDirective') {
        parent.children.splice(index, 1, paragraph(text));
        return [SKIP, index + 1];
      }

      // A container holds normal markdown, so keep its children and only
      // restore the opening and closing fence lines as text. The label
      // (`:::name[label]`) is part of the opening line, so its child is
      // dropped.
      const lines = text.split('\n');
      const replacement = [
        paragraph(lines[0]),
        ...node.children.filter((child: any) => !child.data?.directiveLabel),
      ];
      // Strip blockquote markers, since a nested container's lines start
      // with them. An unclosed container runs to the end of the document and
      // has no closing fence.
      const closing = lines.length > 1 ? lines[lines.length - 1] : '';
      const fence = closing.replace(/^[\s>]*/, '').trimEnd();
      if (/^:{3,}$/.test(fence)) replacement.push(paragraph(fence));

      parent.children.splice(index, 1, ...replacement);
      // Visit the restored children, so unknown directives inside are
      // restored too.
      return index + 1;
    });
  };
}
