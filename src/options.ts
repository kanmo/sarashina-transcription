import {readKey, saveKey, deleteKey, KeyMode} from './keys.js';

const key = document.getElementById('key') as HTMLInputElement;
const status = document.getElementById('status')!;
const remove = document.getElementById('remove') as HTMLButtonElement;
const controls = document.querySelector('fieldset')!;
const remember = document.getElementById('remember') as HTMLInputElement;

async function refresh() {
  const {key: apiKey, mode} = await readKey();
  remember.checked = mode === KeyMode.Device;
  key.required = !apiKey;
  key.placeholder = apiKey ? '設定済み' : '';
  remove.disabled = !apiKey;
  status.textContent = apiKey ? '登録済み' : '未登録';
}

async function update(operation: () => Promise<void>, message: string) {
  controls.disabled = true;
  try {
    await operation();
    await refresh();
    key.value = '';
    status.textContent = message;
  } catch {
    status.textContent = '設定を変更できませんでした';
  } finally {
    controls.disabled = false;
  }
}

document.querySelector('form')!.onsubmit = async event => {
  event.preventDefault();
  const apiKey = key.value.trim();
  if (apiKey && !/^[\x21-\x7e]+$/.test(apiKey)) {
    status.textContent = 'キーを確認してください';
    return;
  }
  const mode = remember.checked ? KeyMode.Device : KeyMode.Session;
  await update(() => saveKey(apiKey, mode), '保存しました');
};
remove.onclick = () => update(deleteKey, '削除しました');

await refresh();
controls.disabled = false;
