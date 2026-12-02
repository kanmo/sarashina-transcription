const maxChars = 700;
const openingChars = 90;
const unsupported = /[^\p{Unified_Ideograph}々〇〆ぁ-ゖゝゞァ-ヺヽヾーｦ-ﾟa-zA-Z0-9Ａ-Ｚａ-ｚ０-９\s!$%&',./:?！＄％＆＇，－．／：？～、。〜「」『』〖〗〈〉《》〔〕（）｢｣()\-]/gu;
const segmenter = new Intl.Segmenter('ja', {granularity: 'sentence'});

export function splitArticle(blocks: string[]) {
  const chunks = [];
  let current: string[] = [];
  for (const block of blocks) {
    const clean = block.replace(/…/gu, '、').normalize('NFKC')
      .replace(unsupported, ' ').replace(/\s+/gu, ' ').trim();
    if (!clean) {
      continue;
    }
    let separator = '\n';
    for (const {segment} of segmenter.segment(clean)) {
      const points = Array.from(segment.trim());
      const limit = chunks.length ? maxChars : openingChars;
      // Prefer a sentence boundary, even when the first sentence exceeds the opening target.
      if (current.length && current.length + points.length + 1 > limit) {
        chunks.push(current.join(''));
        current = [];
      }
      if (current.length) {
        current.push(separator);
      }
      separator = ' ';
      for (const point of points) {
        if (current.length === maxChars) {
          chunks.push(current.join(''));
          current = [];
        }
        current.push(point);
      }
    }
  }
  if (current.length) {
    chunks.push(current.join(''));
  }

  // A single readable character needs punctuation to meet the API minimum.
  return chunks.map(chunk => chunk.trim()).filter(Boolean)
    .map(chunk => Array.from(chunk).length === 1 ? chunk + '。' : chunk);
}
