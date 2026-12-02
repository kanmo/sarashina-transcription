import test from 'node:test';
import assert from 'node:assert/strict';
import {readArticle} from '../dist/article.js';

test('reads nested sections in order, excludes navigation and falls back to article', t => {
  function element(tag, ...content) {
    return {
      tagName: tag.toUpperCase(), nodeType: 1,
      matches: selector => selector.split(',').includes(tag),
      closest: () => null, getClientRects: () => [{}],
      childNodes: content.map(item => typeof item === 'string' ? {nodeType: 3, textContent: item} : item)
    };
  }
  const root = element('main', element('nav', '目次'), element('h1', '記事'),
    element('section', element('p', 'これは', element('a', '最初'), 'です。')),
    element('section', element('h2', '続き'), element('p', '終わり。')),
    element('aside', 'おすすめ'), element('small', '非表示'));
  let main = [root];
  globalThis.Node = {ELEMENT_NODE: 1, TEXT_NODE: 3};
  globalThis.document = {querySelectorAll: selector => selector === 'article' ? [element('article', '代替本文')] : main};
  globalThis.getComputedStyle = node => ({display: {A: 'inline', SMALL: 'none'}[node.tagName] ?? 'block'});
  t.after(() => { delete globalThis.Node; delete globalThis.document; delete globalThis.getComputedStyle; });
  assert.deepEqual(readArticle(), ['記事', 'これは最初です。', '続き', '終わり。']);
  main = [];
  assert.deepEqual(readArticle(), ['代替本文']);
});
