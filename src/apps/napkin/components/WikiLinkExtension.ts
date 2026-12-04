import { InputRule, Node, mergeAttributes } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wikilink: {
      insertWikilink: (target: string) => ReturnType;
    };
  }
}

export const WikiLinkExtension = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      target: {
        default: '',
        parseHTML: (el: HTMLElement) =>
          (el.getAttribute('data-wikilink') || el.textContent || '').trim(),
        renderHTML: (attrs: Record<string, unknown>) => ({
          'data-wikilink': String(attrs.target ?? ''),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const target = String(node.attrs.target ?? '').trim();
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class: 'nk-wikilink',
        'data-wikilink': target,
        contenteditable: 'false',
        role: 'link',
        tabindex: '0',
      }),
      target,
    ];
  },

  renderText({ node }) {
    return `[[${String(node.attrs.target ?? '')}]]`;
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^[\]\n]+)\]\]$/,
        handler: ({ state, range, match }) => {
          const target = match[1]?.trim();
          if (!target) return;
          const node = this.type.create({ target });
          state.tr.replaceWith(range.from, range.to, [node, state.schema.text(' ')]);
        },
      }),
    ];
  },

  addCommands() {
    return {
      insertWikilink:
        (target: string) =>
        ({ commands }) => {
          const cleaned = target.trim();
          if (!cleaned) return false;
          return commands.insertContent([
            { type: this.name, attrs: { target: cleaned } },
            { type: 'text', text: ' ' },
          ]);
        },
    };
  },
});
