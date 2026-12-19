import assert from 'node:assert/strict';
import test from 'node:test';

process.env.MOODBOARD_LANG = 'en';
const { errorMessage } = await import('../public/error-messages.js');

test('English diagnostics include board recovery, imports and store validation', () => {
  assert.match(errorMessage('画板列表已从备份恢复。'), /backup/);
  assert.match(errorMessage('缺少这份存档的原图。请将配套的 assets 文件夹和 board.json 放在一起。'), /assets.*board\.json/);
  assert.match(errorMessage('Pinterest 未提供这张 Pin 的公开图片。可以在网页上复制图片，再粘贴到画板。'), /Pinterest.*paste/);
  assert.match(errorMessage('无效的 w'), /width/);
  assert.match(errorMessage('组说明 不能为空'), /Group note/);
  assert.match(errorMessage('找不到卡片'), /Card/);
});

test('only service strings are translated, preserving dynamic names and unknown text', () => {
  assert.equal(errorMessage('未知的创作语境「冬日手稿」'), 'Unknown context “冬日手稿”.');
  assert.equal(errorMessage('无法更新字段 雨'), 'Cannot update the field “雨”.');
  for (const message of ['无效的 标本', '写着「找不到卡片」的牌子', 'constructor', '__proto__', 'Network error', undefined]) {
    assert.equal(errorMessage(message), message);
  }
});
