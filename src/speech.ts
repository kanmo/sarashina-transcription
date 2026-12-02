const endpoint = 'https://api.sarashina.ai/v1/audio/speech';
const minute = 60_000;
const requestsPerMinute = 6;
const rateLimited = 429;
const timeout = 120_000;

export async function reserveSlot(storage: StorageArea<SessionData>, now: number) {
  const {nextStart = 0, starts = []} = await storage.get(['nextStart', 'starts']);
  const recent = starts.filter(time => time > now - minute);
  const available = Math.max(nextStart, recent.length >= requestsPerMinute ? recent[0] + minute : 0);
  if (available > now) {
    return {wait: available - now};
  }
  await storage.set({starts: [...recent, now], nextStart: now + minute / requestsPerMinute});
  return {wait: 0};
}

export async function setCooldown(storage: StorageArea<SessionData>, delay: number) {
  const {nextStart = 0} = await storage.get('nextStart');
  await storage.set({nextStart: Math.max(nextStart, Date.now() + delay)});
}

export async function synthesize(text: string, key: string, signal: AbortSignal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      'sarashina-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({model: 'sarashina3.2-tts', voice: 'ja_f_1', input: text, response_format: 'mp3'})
  });
  if (response.status === rateLimited) {
    const retry = response.headers.get('Retry-After');
    return {delay: /^\d+$/.test(retry ?? '') ? Number(retry) * 1000 : minute};
  }
  if (!response.ok) {
    throw new Error('音声生成に失敗しました（HTTP ' + response.status + '）');
  }
  return {audio: await response.blob()};
}
