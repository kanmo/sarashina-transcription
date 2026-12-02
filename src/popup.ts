import {speeds} from './speeds.js';

const get = (id: string) => document.getElementById(id)!;
const speedSelect = get('speed') as HTMLSelectElement;
for (const speed of speeds) {
  speedSelect.add(new Option(speed + '倍', String(speed)));
}
const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
let busy = false;
let commanding = false;
let revision = 0;
let notice = '';
let action: PopupAction = 'pause';

async function update(type: PopupAction = 'status') {
  if (commanding || (busy && type === 'status')) {
    return;
  }
  const version = ++revision;
  busy = true;
  commanding = type !== 'status';
  try {
    if (type !== 'status') {
      notice = '';
      speedSelect.disabled = true;
      await request(type);
    }
    const {job, message, playing, active, until, speed} = await request('status');
    if (version !== revision) {
      return;
    }
    speedSelect.value = String(speed);
    speedSelect.disabled = false;
    action = job?.paused ? 'resume' : 'pause';
    get('start').hidden = !!job && job.tabId === tab?.id;
    get('start').textContent = job ? 'ここを読む' : 'このページの本文を読む';
    (get('start') as HTMLButtonElement).disabled = !tab;
    get('pause').hidden = get('stop').hidden = !job;
    get('pause').textContent = job?.paused ? '再開' : '一時停止';
    const label = job?.paused ? '一時停止中' : playing ? '読み上げ中' : '次の音声を準備中';
    const seconds = Math.ceil(((until ?? 0) - Date.now()) / 1000);
    const wait = seconds > 0 ? '・次の送信まで' + seconds + '秒' : '';
    const traffic = active ? '・通信中 ' + active + '件' : '';
    get('status').textContent = notice || (job ? label + traffic + wait + '（' + (job.index + 1) + ' / ' + job.total + '）' : message || '本文をSarashinaに送信して読み上げます');
  } catch (error) {
    notice = error instanceof Error ? error.message : '読み上げ操作に失敗しました';
    get('status').textContent = notice;
  } finally {
    if (version === revision) {
      busy = false;
      commanding = false;
    }
  }
}

async function request(type: PopupAction) {
  const result = await chrome.runtime.sendMessage({target: 'worker', type, tabId: tab?.id, speed: Number(speedSelect.value)});
  if (result.error) {
    throw new Error(result.error);
  }
  return result;
}
speedSelect.onchange = () => update('speed');
get('start').onclick = () => update('start');
get('stop').onclick = () => update('stop');
get('pause').onclick = () => update(action);
get('options').onclick = () => chrome.runtime.openOptionsPage();
await update();
setInterval(update, 1000);
