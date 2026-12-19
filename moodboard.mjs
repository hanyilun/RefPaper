import { errorMessage } from './public/error-messages.js';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { allAspects, aspectGuide, aspectLabel, boardCustomAspects, resolveAspectInput } from './public/lenses.js';
import { t, isEnglish } from './public/i18n.js';
import { categories, contextHint, contextPresets, contextLabel } from './public/vocabulary.js';
import { notesForGroup, noteOwner } from './public/group-notes.mjs';

const projectDir = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(projectDir, process.env.MDB_DATA_DIR || 'data');
const port = Number(process.env.MDB_PORT || 47321);
const origin = `http://127.0.0.1:${port}`;

const help = isEnglish ? `RefPaper

  node moodboard.mjs open                 Open the board in your browser
  node moodboard.mjs board                Full board JSON (alias: read)
  node moodboard.mjs selected             Current selection with paths to the originals
  node moodboard.mjs labels [name]        Presets and reading instructions, offline
  node moodboard.mjs labels --categories
  node moodboard.mjs labels --contexts
  node moodboard.mjs labels "Visual hierarchy" --context "Digital product"
  node moodboard.mjs note <selected|cardID> [--adopted] "Note"
  node moodboard.mjs group-note <selected|groupID> [--adopted] [--cards id1,id2] "Note"
  node moodboard.mjs annotate <selected|id1,id2> [--adopted] "What connects the references"
  node moodboard.mjs tag <selected|cardID> "Observation"
  node moodboard.mjs decision <selected|ID> <take|avoid|clear> "Tag" ["Detail"]
  node moodboard.mjs group-name <selected|groupID> "Name"

The local service starts on demand. Set MDB_PORT or MDB_DATA_DIR to choose an instance.
Set MOODBOARD_LANG to en or zh for CLI messages. Stored keys are language-independent.` : `参考画板

  node moodboard.mjs open                         启动画板并在浏览器中打开
  node moodboard.mjs board                        以 JSON 读取完整画板（别名 read）
  node moodboard.mjs selected                     查看选中的卡片和原图路径，或选中的参考组
  node moodboard.mjs labels ["标签名"]             离线查询参考组和卡片共用的预设标签及其 AI 读图说明
  node moodboard.mjs labels --categories           查看标签分类和原始键
  node moodboard.mjs labels --contexts             查看创作语境和各自推荐的标签
  node moodboard.mjs labels "视觉层级" --context "数字产品"
  node moodboard.mjs note <selected|卡片ID> "备注"
  node moodboard.mjs note <selected|卡片ID> --adopted "生成时采用的备注"
  node moodboard.mjs group-note <selected|参考组ID> [--adopted] [--cards 卡片ID1,卡片ID2] "组说明"
  node moodboard.mjs annotate selected [--adopted] "在共同参考组记录选中图片的联系"
  node moodboard.mjs annotate "卡片ID1,卡片ID2" [--adopted] "组说明"
  node moodboard.mjs tag <selected|卡片ID> "待讨论的读图线索"
  node moodboard.mjs decision <selected|卡片ID|参考组ID> <take|avoid|clear> "维度" ["具体说明"]
  node moodboard.mjs group-name <selected|参考组ID> "组名"

take 表示取用，avoid 表示避开，clear 会清除指定维度的取舍。切换取舍时省略说明会保留原文。

未运行的本地服务会按需启动。MDB_PORT 和 MDB_DATA_DIR 可用于选择其他画板实例。`;

function samePath(left, right) {
  const canonical = (value) => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
  return typeof left === 'string' && canonical(left) === canonical(right);
}

async function serviceIsReady() {
  let response;
  try {
    response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000), redirect: 'error' });
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED' || error.name === 'TimeoutError') return false;
    throw error;
  }
  const health = response.ok && await response.json().catch(() => null);
  if (health?.app !== 'local-moodboard') throw new Error(t(`端口 ${port} 已被其他服务占用。可用 MDB_PORT 选择空闲端口。`, `Port ${port} is busy. Set MDB_PORT to another port.`));
  if (!samePath(health.dataDir, dataDir)) {
    throw new Error(t(`端口 ${port} 上的画板使用另一个资料目录：${health.dataDir}。请检查 MDB_DATA_DIR 或改用另一个端口。`, `Port ${port} is serving ${health.dataDir}. Check MDB_DATA_DIR or change the port.`));
  }
  return true;
}

// A short-lived OS socket elects one launcher when several CLI invocations start at once.
async function claimStartup() {
  const address = process.platform === 'win32'
    ? `\\\\.\\pipe\\local-moodboard-start-${port}`
    : join(tmpdir(), `local-moodboard-${process.getuid?.() ?? 'user'}-${port}.sock`);
  const lock = createServer((socket) => socket.destroy());
  try {
    await new Promise((accept, reject) => {
      lock.once('error', reject);
      lock.listen({ path: address, exclusive: true }, accept);
    });
    return lock;
  } catch (error) {
    if (error.code === 'EADDRINUSE') return null;
    throw error;
  }
}

async function ensureService() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(t('MDB_PORT 应为 1 到 65535 之间的端口号。', 'MDB_PORT must be a port number from 1 to 65535.'));
  if (await serviceIsReady()) return;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const lock = await claimStartup();
    if (lock) {
      try {
        if (await serviceIsReady()) return;
        const child = spawn(process.execPath, [join(projectDir, 'server.mjs')], {
          cwd: projectDir, env: { ...process.env, MDB_DATA_DIR: dataDir, MDB_PORT: String(port) },
          detached: true, windowsHide: true, stdio: 'ignore',
        });
        let failure;
        child.once('error', (error) => { failure = error; });
        child.once('exit', (code) => { failure = new Error(t(`画板服务已退出（${code}）。在项目目录运行 node server.mjs 可查看启动错误。`, `Board server exited (${code}). Run node server.mjs for details.`)); });
        child.unref();
        do {
          if (await serviceIsReady()) return;
          if (failure) throw failure;
          await delay(130);
        } while (Date.now() < deadline);
      } finally {
        await new Promise((done) => lock.close(done));
      }
    } else {
      await delay(130);
      if (await serviceIsReady()) return;
    }
  }
  throw new Error(t(`等待本地画板超时。请在项目目录运行 node server.mjs 检查 ${origin}。`, `Timed out waiting for ${origin}. Run node server.mjs for details.`));
}

async function request(path, body) {
  const response = await fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000), redirect: 'error',
  });
  const result = await response.json();
  if (!response.ok) throw new Error(errorMessage(result.error?.message || result.error) || `HTTP ${response.status}`);
  return result;
}

function describe(board, target) {
  if (target === 'selected' && board.selectionItems?.length > 1) {
    return {kind:'multiple', items:board.selectionItems.map(item => describe(board, item.id)), revision:board.revision};
  }
  const selection = target === 'selected' ? board.selection : null;
  if (target === 'selected' && !selection) return { selection: null };
  const id = selection?.id ?? target;
  const card = (!selection || selection.kind === 'card') && board.cards.find((entry) => entry.id === id);
  if (card) {
    const asset = board.assets.find((entry) => entry.id === card.assetId);
    return { kind: 'card', id, card, asset, originalPath: asset?.originalPath, revision: board.revision };
  }
  const pool = (!selection || selection.kind === 'pool') && board.pools.find((entry) => entry.id === id);
  if (pool) return { kind: 'pool', id, pool, annotations: notesForGroup(board, id), revision: board.revision };
  throw new Error(t(`找不到目标 ${id}。用 board 查看当前卡片与参考组的 ID。`, `No target with ID ${id}. Run board to see card and group IDs.`));
}

function groupNoteArgs(words) {
  const usage = t('用法：node moodboard.mjs group-note <selected|参考组ID> [--adopted] [--cards 卡片ID1,卡片ID2] "组说明"', 'Usage: node moodboard.mjs group-note <selected|groupID> [--adopted] [--cards id1,id2] "Note"');
  let adopted = false, cardIds, i = 0;
  while (words[i]?.startsWith('--')) {
    const option = words[i++];
    if (option === '--') break;
    if (option === '--adopted' && !adopted) adopted = true;
    else if (option === '--cards' && !cardIds && words[i] && !words[i].startsWith('--')) {
      cardIds = words[i++].split(',').map(id => id.trim());
      if (cardIds.some(id => !id)) throw new Error(usage);
    } else throw new Error(usage);
  }
  const text = words.slice(i).join(' ');
  if (!text.trim()) throw new Error(usage);
  return { text, adopted, cardIds: cardIds ?? [] };
}

async function openBrowser() {
  let executable, args;
  if (process.platform === 'win32') {
    executable = 'rundll32.exe';
    args = ['url.dll,FileProtocolHandler', `${origin}/`];
  } else {
    executable = process.platform === 'darwin' ? 'open' : 'xdg-open';
    args = [`${origin}/`];
  }
  const child = spawn(executable, args, { detached: true, windowsHide: true, stdio: 'ignore' });
  await new Promise((done, reject) => { child.once('spawn', done); child.once('error', reject); });
  child.unref();
}

function labels(args) {
  if (args.length === 1 && args[0] === '--categories') return categories;
  if (args.length === 1 && args[0] === '--contexts') return isEnglish
    ? contextPresets.map(item => ({ ...item, key: item.name, name: contextLabel(item.name) })) : contextPresets;
  if (args.length > 1 && (args.length !== 3 || args[1] !== '--context')) {
    throw new Error(t('用法：node moodboard.mjs labels ["标签名" [--context "创作语境"] | --categories | --contexts]', 'Usage: node moodboard.mjs labels ["Tag" [--context "Context"] | --categories | --contexts]'));
  }
  const describeLabel = key => {
    const { instruction, source } = aspectGuide(key);
    // Existing clients use the display name and question. Keys identify stored choices.
    return { key, name: aspectLabel(key), question: instruction, source };
  };
  if (!args.length) return allAspects.map(describeLabel);
  const name = args[0].trim();
  const key = allAspects.find(aspect => aspectLabel(aspect).toLowerCase() === name.toLowerCase());
  if (!key) throw new Error(t(`「${name}」没有预设标签指南。运行 node moodboard.mjs labels 查看可用名称。`, `No guide for “${name}”. Run node moodboard.mjs labels for available names.`));
  const guide = describeLabel(key);
  if (args.length === 3) {
    const context = contextPresets.find(entry => entry.name === args[2].trim() || contextLabel(entry.name).toLowerCase() === args[2].trim().toLowerCase());
    if (!context) throw new Error(t('未知的创作语境。运行 node moodboard.mjs labels --contexts 查看可用名称。', 'Unknown context. Run node moodboard.mjs labels --contexts for available names.'));
    guide.context = contextLabel(context.name);
    guide.contextInstruction = context.instruction;
    guide.contextHint = contextHint(key, context.name);
  }
  return guide;
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);
  if (['help', '-h', '--help'].includes(command)) return help;
  if (command === 'labels') return labels(args);
  const writing = ['note', 'annotate', 'group-note', 'tag', 'decision', 'group-name'].includes(command);
  if (!writing && !['open', 'board', 'read', 'selected'].includes(command)) throw new Error(t(`未知命令 ${command}。运行 node moodboard.mjs help 查看用法。`, `Unknown command ${command}. Run node moodboard.mjs help.`));
  const [target, ...words] = args;
  const [mode, aspect, ...details] = words;
  if (command === 'decision' && (!target || !['take', 'avoid', 'clear'].includes(mode) || !aspect?.trim())) {
    throw new Error(t('用法：node moodboard.mjs decision <selected|卡片ID|参考组ID> <take|avoid|clear> "维度" ["具体说明"]', 'Usage: node moodboard.mjs decision <selected|ID> <take|avoid|clear> "Tag" ["Detail"]'));
  }
  const groupNote = command === 'group-note' ? groupNoteArgs(words) : null;
  const adopted = (command === 'note' || command === 'annotate') && words[0] === '--adopted';
  const text = words.slice(adopted ? 1 : 0).join(' ');
  if (command === 'annotate' && (!target || !text.trim())) {
    throw new Error(t('用法：node moodboard.mjs annotate <selected|卡片ID1,卡片ID2> [--adopted] "组说明"', 'Usage: node moodboard.mjs annotate <selected|id1,id2> [--adopted] "Note"'));
  }
  if (writing && (!target || !text.trim())) throw new Error(t(`用法：node moodboard.mjs ${command} <selected|ID> "文字"`, `Usage: node moodboard.mjs ${command} <selected|ID> "Text"`));
  if (!writing && args.length) throw new Error(t(`命令 ${command} 无需额外参数。`, `The ${command} command takes no additional arguments.`));

  await ensureService();
  if (command === 'open') {
    await openBrowser();
    return origin;
  }
  // Resolve once so a board switch during this command cannot redirect its write.
  const active = await request('/api/boards/active');
  const prefix = '/b/' + encodeURIComponent(active.id);
  const board = await request(prefix + '/api/board');
  const operate = operation => request(prefix + '/api/op', operation);
  if (command === 'board' || command === 'read') return board;
  if (command === 'selected') {
    const result = describe(board, 'selected');
    if (board.annotations?.length && (result.kind === 'card' || result.kind === 'multiple')) {
      const ids = new Set(board.selectionItems.map(ref => ref.id));
      result.annotations = board.annotations.filter(a =>
        ids.has(noteOwner(board, a)) || a.cardIds.some(id => ids.has(id)));
    }
    return result;
  }

  if (groupNote || command === 'annotate') {
    // Capture this selection once. The server rechecks each ID against the latest board.
    let fields;
    if (groupNote) {
      const entry = describe(board, target);
      if (entry.kind !== 'pool') throw new Error(t('请指定参考组 ID 或只选择一个参考组。', 'Select one group or specify a group ID.'));
      fields = { poolId: entry.id, ...groupNote };
    } else {
      if (target === 'selected' && board.selectionItems.some(ref => ref.kind !== 'card')) {
        throw new Error(t('自动归组时请只选择图片卡片。', 'Select only image cards to find their common group.'));
      }
      const cardIds = target === 'selected'
        ? board.selectionItems.map(ref => ref.id)
        : target.split(',').map(id => id.trim());
      fields = { cardIds, text, adopted };
    }
    const id = randomUUID();
    const updated = await operate({ type: 'annotation.add', id, ...fields });
    const annotation = updated.annotations.find(entry => entry.id === id);
    return { kind: 'annotation', id, annotation, revision: updated.revision };
  }

  const entry = describe(board, target);
  if (entry.kind === 'multiple') {
    if (command !== 'tag') throw new Error(t('当前选中了多个对象。请指定单个对象的 ID。', 'Multiple objects selected. Specify one ID.'));
    if (entry.items.some(item => item.kind !== 'card')) throw new Error(t('批量添加读图线索时请只选择图片卡片。', 'Select only image cards to add observations in bulk.'));
    const items = entry.items.map(({kind,id}) => ({kind,id}));
    const updated = await operate({type:'items.tag',items,tag:text});
    return {kind:'multiple',items:items.map(item=>describe(updated,item.id)),revision:updated.revision};
  }
  if (!entry.id) throw new Error(t('画板尚未选中目标。可以先点选对象或直接使用固定 ID。', 'Select an item on the board or provide an ID.'));
  if (command === 'group-name') {
    if (entry.kind !== 'pool') throw new Error(t('请指定要命名的参考组，或先在画板上选中参考组。', 'Select a group or enter its ID to rename it.'));
    const updated = await operate({ type:'pool.patch', id:entry.id, patch:{title:text.trim()} });
    return describe(updated, entry.id);
  }
  if (command === 'decision') {
    const detail = details.length ? details.join(' ') : undefined;
    const name = aspect.trim();
    const tags = entry.kind === 'pool' ? (entry.pool.referenceTags ?? {}) : entry.card;
    const known = tags.customAspects?.includes(name) || tags.decisions?.some(d => d.aspect === name);
    const shared = boardCustomAspects(board).find(aspect => aspectLabel(aspect) === name);
    const key = known ? name : (shared ?? resolveAspectInput(tags, name));
    const updated = await operate({ type:'decision.set', kind:entry.kind, id:entry.id, mode, aspect:key, detail });
    return describe(updated, entry.id);
  }
  if (entry.kind !== 'card') throw new Error(t('请指定图片卡片来写备注或读图线索。', 'Select an image card to add a note or observation.'));
  const operation = command === 'note'
    ? { type: 'note.add', id: entry.id, text, adopted }
    : { type: 'tag.add', kind: entry.kind, id: entry.id, tag: text };
  const updated = await operate(operation);
  return describe(updated, entry.id);
}

try {
  const result = await main();
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
