import {readKey} from './keys.js';
import {normalSpeed, speeds} from './speeds.js';
import {readArticle} from './article.js';
import {splitArticle} from './text.js';
import {reserveSlot, setCooldown} from './speech.js';

const store = chrome.storage.session;
const playerPage = 'player.html';
const watchdog = 'reader-recovery';
const playerUrl = chrome.runtime.getURL(playerPage);
const popupUrl = chrome.runtime.getURL('popup.html');
let queue: Promise<unknown> = Promise.resolve();

// Serialize tab changes, playback checkpoints and quota reservations.
function dispatch<T>(task: () => Promise<T>) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

function player(command: PlayerCommand) {
  return chrome.runtime.sendMessage({target: 'player', ...command});
}

async function hasPlayer() {
  const contexts = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [playerUrl]});
  return contexts.length > 0;
}

async function ensurePlayer() {
  if (!await hasPlayer()) {
    await chrome.offscreen.createDocument({
      url: playerPage, reasons: ['AUDIO_PLAYBACK', 'BLOBS'],
      justification: '生成した音声をBlob URLで先読みし、記事の順に再生するため'
    });
  }
}

async function showTraffic(job: ReaderJob, stats: Indicator) {
  const {tabId, documentId} = job;
  const text = !stats.finished && stats.active ? String(stats.active) : '';
  // Navigation can remove the target document before its last update arrives.
  await Promise.allSettled([
    chrome.tabs.sendMessage(tabId, {target: 'reader-indicator', ...stats}, {documentId}),
    chrome.action.setBadgeText({tabId, text})
  ]);
}

async function finish(message: string) {
  const {job} = await store.get('job');
  if (job) {
    await showTraffic(job, {finished: true});
  }
  if (await hasPlayer()) {
    await chrome.offscreen.closeDocument();
  }
  await chrome.alarms.clear(watchdog);
  await store.remove(['job', 'chunks']);
  await store.set({message});
}

async function restore(job: ReaderJob) {
  await ensurePlayer();
  const status = await player({type: 'status'});
  if (status.id === job.id) {
    return status;
  }
  const {chunks, speed = normalSpeed} = await store.get(['chunks', 'speed']);
  return player({type: 'start', id: job.id, index: job.index, chunks: chunks!, speed});
}

async function begin(tabId: number) {
  const {key: apiKey} = await readKey();
  if (!apiKey) {
    throw new Error('設定でAPIキーを登録してください');
  }
  let document;
  try {
    [document] = await chrome.scripting.executeScript({target: {tabId}, func: readArticle});
  } catch {
    throw new Error('このページにはアクセスできません');
  }
  const chunks = splitArticle(document.result);
  if (!chunks.length) {
    throw new Error('読み上げられる本文が見つかりません');
  }
  await finish('');
  const job = {
    id: crypto.randomUUID(), tabId, documentId: document.documentId,
    index: 0, total: chunks.length, paused: false
  };
  try {
    await store.set({job, chunks});
    await chrome.scripting.executeScript({
      target: {tabId, documentIds: [document.documentId]}, files: ['indicator.js']
    });
    await chrome.alarms.create(watchdog, {periodInMinutes: 1});
    await restore(job);
  } catch (error) {
    await finish(error instanceof Error ? error.message : '読み上げを開始できませんでした');
    throw error;
  }
}

async function handle(msg: WorkerMessage, sender: Sender) {
  const {job, message = '', speed = normalSpeed} = await store.get(['job', 'message', 'speed']);
  if (sender.url === playerUrl) {
    if (msg.type === 'cooldown') {
      await setCooldown(store, msg.delay);
      return {};
    }
    if (!job || !('id' in msg) || msg.id !== job.id) {
      throw new Error('読み上げを終了しました');
    }
    if (msg.type === 'reserve') {
      const {key: apiKey} = await readKey();
      if (!apiKey) {
        throw new Error('設定でAPIキーを登録してください');
      }
      const slot = await reserveSlot(store, Date.now());
      return slot.wait ? slot : {key: apiKey};
    }
    if (msg.type === 'traffic') {
      await showTraffic(job, {active: msg.active, waiting: job.paused ? 0 : msg.waiting, until: msg.until});
    }
    if (msg.type === 'failure') {
      await finish(msg.message);
    }
    if (msg.type === 'progress') {
      if (msg.index === job.total) {
        await finish('最後まで読み上げました');
      } else {
        await store.set({job: {...job, index: msg.index}});
      }
    }
    return {};
  }
  if (sender.url !== popupUrl) {
    throw new Error('操作を受け付けられません');
  }
  if (msg.type === 'speed') {
    if (!speeds.includes(msg.speed)) {
      throw new Error('読み上げ速度を確認してください');
    }
    await store.set({speed: msg.speed});
    if (job && await hasPlayer()) {
      await player({type: 'speed', id: job.id, speed: msg.speed});
    }
    return {};
  }
  if (msg.type === 'start') {
    if (msg.tabId === undefined) {
      throw new Error('ページを開いてください');
    }
    await begin(msg.tabId);
    return {};
  }
  if (!job) {
    return {message, speed};
  }
  if (msg.type === 'stop') {
    await finish('停止しました');
    return {};
  }
  if (msg.type === 'pause' || msg.type === 'resume') {
    job.paused = msg.type === 'pause';
    await store.set({job});
    if (job.paused && await hasPlayer()) {
      const status = await player({type: 'pause', id: job.id});
      await showTraffic(job, {active: status.active ?? 0, waiting: 0, until: 0});
    }
    if (!job.paused) {
      await restore(job);
      await player({type: 'resume', id: job.id});
    }
  }
  let status: ReaderReply = {};
  if (!job.paused) {
    status = await restore(job);
  } else if (await hasPlayer()) {
    status = await player({type: 'status'});
  }
  return {job, speed, playing: status.playing, active: status.active, until: job.paused ? 0 : status.until};
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.target !== 'worker' || sender.id !== chrome.runtime.id) {
    return;
  }
  dispatch(() => handle(msg, sender)).then(reply, error => reply({error: error.message}));
  return true;
});

function leave(tabId: number, documentId?: string) {
  void dispatch(async () => {
    const {job} = await store.get('job');
    if (job?.tabId === tabId && job.documentId !== documentId) {
      await finish('ページを離れたため停止しました');
    }
  });
}
chrome.tabs.onRemoved.addListener(tabId => leave(tabId));
chrome.webNavigation.onCommitted.addListener(event => {
  if (event.frameId === 0) {
    leave(event.tabId, event.documentId);
  }
});
chrome.webNavigation.onHistoryStateUpdated.addListener(event => {
  if (event.frameId === 0) {
    leave(event.tabId);
  }
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === watchdog) {
    void dispatch(async () => {
      const {job} = await store.get('job');
      if (job && !job.paused) {
        await restore(job);
      }
    });
  }
});
