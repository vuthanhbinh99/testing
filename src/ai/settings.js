// Lựa chọn AI của người dùng trên máy này. Không chứa key.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toolHome } from '../text.js';
import { PROVIDERS } from './providers.js';

const settingsFile = () => path.join(toolHome(), 'ai.json');

// approvedHost: máy chủ mà người dùng đã đồng ý cho tool gửi mã nguồn tới.
export async function loadAiSettings() {
  try {
    const { provider, model, approvedHost } = JSON.parse(await readFile(settingsFile(), 'utf8'));
    return Object.hasOwn(PROVIDERS, provider) && model ? { provider, model, approvedHost } : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

export async function saveAiSettings({ provider, model, approvedHost }) {
  const file = settingsFile();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ provider, model, approvedHost }, null, 2)}\n`, 'utf8');
}
