// Runs in the active document's isolated world after a user gesture.
export function readArticle() {
  const skip = 'nav,aside,footer,form,button,input,select,textarea,[contenteditable]:not([contenteditable=false]),[hidden],[inert],[aria-hidden=true],[role=navigation],script,style,template,rt,rp';
  const blocks: string[] = [];
  let line = '';

  function flush() {
    const text = line.trim();
    if (text) {
      blocks.push(text);
    }
    line = '';
  }

  function visit(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      line += (node.textContent ?? '').replace(/\s+/gu, ' ');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    const element = node as Element;
    if (element.matches(skip)) {
      return;
    }
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.contentVisibility === 'hidden') {
      return;
    }

    // Separate block boundaries while keeping inline links within their sentence.
    const block = element.tagName === 'BR' || !['inline', 'contents', 'inline-block'].includes(style.display);
    if (block) {
      flush();
    }
    for (const child of node.childNodes) {
      if (element.matches('details:not([open])') && child !== element.querySelector('summary')) {
        continue;
      }
      visit(child);
    }
    if (block) {
      flush();
    }
  }

  for (const selector of ['main, [role=main]', 'article']) {
    for (const root of document.querySelectorAll(selector)) {
      if (root.closest(skip) || !root.getClientRects().length) {
        continue;
      }
      visit(root);
      flush();
      if (blocks.length) {
        return blocks;
      }
    }
  }
  return [];
}
