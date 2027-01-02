import { JSDOM } from 'jsdom';

/**
 * Omit only indentation between direct children of the Vite template's head.
 * Copy original source slices so all elements and comments retain their bytes.
 * @param {string} template
 * @returns {string}
 */
export function compactMarketingHead(template) {
  const dom = new JSDOM(template, { includeNodeLocations: true });
  try {
    const parts = [];
    let offset = 0;
    for (const node of dom.window.document.head.childNodes) {
      if (node.nodeType !== dom.window.Node.TEXT_NODE) continue;
      const range = dom.nodeLocation(node);
      if (!range || template.slice(range.startOffset, range.endOffset).trim()) continue;
      parts.push(template.slice(offset, range.startOffset));
      offset = range.endOffset;
    }
    parts.push(template.slice(offset));
    return parts.join('');
  } finally {
    dom.window.close();
  }
}
