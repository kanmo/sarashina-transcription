import {normalSpeed} from './speeds.js';
import {synthesize} from './speech.js';

interface Playback {
  id: string; chunks: string[]; index: number; pending: Set<number>; sending: Set<number>;
  ready: Map<number, Blob | Error>; until: number; player: HTMLAudioElement; abort: AbortController;
  timer?: number; paused?: boolean; url?: string;
}
let session: Playback | undefined;
const notify = (event: PlayerEvent) => chrome.runtime.sendMessage({target: 'worker', ...event});

function stop() {
  const old = session;
  session = undefined;
  if (!old) {
    return;
  }
  old.abort.abort();
  clearTimeout(old.timer);
  old.player.pause();
  old.player.removeAttribute('src');
  old.player.load();
  URL.revokeObjectURL(old.url ?? '');
}

function fail(job: Playback, error: Error) {
  if (session === job) {
    stop();
    void notify({type: 'failure', id: job.id, message: error.message});
  }
}

function play(job: Playback) {
  if (!job.paused && job.url) {
    job.player.play().catch(error => {
      if (!job.paused && error.name !== 'AbortError') {
        fail(job, error);
      }
    });
  }
}

function stats(job: Playback) {
  const next = job.index + Number(!!job.url);
  const waiting = Number(next < job.chunks.length && !job.ready.has(next) && !job.sending.has(next));
  return {active: job.sending.size, waiting, until: job.until};
}

function report(job: Playback) {
  if (session === job) {
    void notify({type: 'traffic', id: job.id, ...stats(job)});
  }
}

function delayFill(job: Playback, wait: number) {
  job.until = Math.max(job.until, Date.now() + wait);
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    job.until = 0;
    advance(job);
  }, job.until - Date.now());
}

async function fetchPart(job: Playback, index: number) {
  job.pending.add(index);
  try {
    const slot = await notify({type: 'reserve', id: job.id});
    if (session !== job || job.paused) {
      return;
    }
    if (slot.error) {
      throw new Error(slot.error);
    }
    if (slot.wait) {
      delayFill(job, slot.wait);
      return;
    }
    if (!slot.key) {
      throw new Error('設定でAPIキーを登録してください');
    }
    job.sending.add(index);
    report(job);
    const result = await synthesize(job.chunks[index], slot.key, job.abort.signal);
    if (result.delay !== undefined) {
      await notify({type: 'cooldown', delay: result.delay});
      if (session === job && result.delay > 0) {
        delayFill(job, result.delay);
      }
    } else {
      job.ready.set(index, result.audio);
    }
  } catch (error) {
    job.ready.set(index, error instanceof Error ? error : new Error(String(error)));
  } finally {
    job.sending.delete(index);
    job.pending.delete(index);
    if (session === job) {
      advance(job);
      report(job);
    }
  }
}

function advance(job: Playback) {
  if (session !== job || job.paused) {
    return;
  }
  // Play the buffered part before requesting its successor.
  if (!job.url && job.ready.has(job.index)) {
    const audio = job.ready.get(job.index)!;
    if (audio instanceof Error) {
      fail(job, audio);
      return;
    }
    job.ready.delete(job.index);
    job.url = URL.createObjectURL(audio);
    job.player.src = job.url;
    play(job);
  }
  if (job.until > Date.now()) {
    return;
  }
  const next = job.index + Number(!!job.url);
  if (next < job.chunks.length && !job.pending.size && !job.ready.has(next)) {
    void fetchPart(job, next);
  }
}

function setSpeed(audio: HTMLAudioElement, speed: number) {
  // Keep the rate when the next buffered clip replaces the source.
  audio.defaultPlaybackRate = speed;
  audio.playbackRate = speed;
}

function start(message: PlayerStart) {
  stop();
  const job: Playback = {
    id: message.id, chunks: message.chunks, index: message.index,
    pending: new Set(), sending: new Set(), ready: new Map(), until: 0,
    player: new Audio(), abort: new AbortController()
  };
  session = job;
  setSpeed(job.player, message.speed ?? normalSpeed);
  job.player.onerror = () => {
    if (job.url) {
      fail(job, new Error('音声を再生できませんでした'));
    }
  };
  job.player.onended = async () => {
    if (job !== session) {
      return;
    }
    URL.revokeObjectURL(job.url!);
    job.url = undefined;
    job.index++;
    await notify({type: 'progress', id: job.id, index: job.index});
    if (job.index === job.chunks.length && session === job) {
      stop();
      return;
    }
    advance(job);
    report(job);
  };
  advance(job);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.target !== 'player' || sender.id !== chrome.runtime.id) {
    return;
  }
  if (message.type === 'start') {
    start(message);
  } else if (session && 'id' in message && session.id === message.id) {
    if (message.type === 'stop') {
      stop();
    } else if (message.type === 'speed') {
      setSpeed(session.player, message.speed);
    } else if (message.type === 'pause') {
      session.paused = true;
      session.player.pause();
    } else if (message.type === 'resume') {
      session.paused = false;
      play(session);
      advance(session);
      report(session);
    }
  }
  reply(session ? {id: session.id, playing: !!session.url, index: session.index, ...stats(session)} : {});
});
