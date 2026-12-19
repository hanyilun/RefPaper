import test from 'node:test';
import assert from 'node:assert/strict';
import { bindBoardSettings } from '../public/board-settings.js';

function editor(t, save) {
  const original = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  const fields = {name: new EventTarget(), goal: new EventTarget(), direction: new EventTarget(), constraints: new EventTarget()};
  const settings = {name: '原名称', goal: '', constraints: ''};
  const binding = bindBoardSettings({
    fields,
    write: async patch => {
      await save(patch);
      render(patch);
    },
    changed: () => binding.render(settings),
    onError: assert.fail,
  });
  function render(patch) {
    Object.assign(settings, patch);
    binding.render(settings);
  }
  function type(key, value) {
    fields[key].value = value;
    fields[key].dispatchEvent(new Event('input'));
  }
  render({});
  return {binding, fields, type, render};
}

test('旧板缺省整体方向为空白，新输入与其他字段独立保存', async t => {
  const patches = [];
  const {binding, fields, type, render} = editor(t, patch => patches.push(patch));
  assert.equal(fields.direction.value, '');
  type('direction', '平静地呈现荒诞');
  render({goal: '新目标', constraints: '保留轮廓'});
  await binding.flush();
  assert.deepEqual(patches, [{ direction: '平静地呈现荒诞' }]);
  assert.equal(fields.direction.value, '平静地呈现荒诞');
  assert.equal(fields.goal.value, '新目标');
  assert.equal(fields.constraints.value, '保留轮廓');
});

test('刷新保留编辑中的字段，较早的保存回执不会覆盖下一次输入', async t => {
  const firstSave = Promise.withResolvers();
  const patches = [];
  const {binding, fields, type, render} = editor(t, patch => {
    patches.push(patch);
    if (patches.length === 1) return firstSave.promise;
  });
  type('name', '第一版');
  render({name: '另一窗口的名称', goal: '另一窗口的目标'});
  assert.equal(fields.name.value, '第一版');
  assert.equal(fields.goal.value, '另一窗口的目标');
  const saving = binding.flush();
  type('name', '第二版');
  type('constraints', '俯视');
  assert.equal(binding.flush(), saving);
  assert.deepEqual(patches, [{name: '第一版'}]);
  firstSave.resolve();
  await saving;
  assert.deepEqual(patches, [{name: '第一版'}, {name: '第二版', constraints: '俯视'}]);
  assert.equal(fields.name.value, '第二版');
  assert.equal(fields.goal.value, '另一窗口的目标');
  assert.equal(binding.dirty, false);
});

test('中文输入法选词期间只保存其他已经完成的字段', async t => {
  const patches = [];
  const {binding, fields, type, render} = editor(t, patch => patches.push(patch));
  fields.name.dispatchEvent(new Event('compositionstart'));
  type('name', 'cao');
  type('goal', '游戏截图');
  await binding.flush();
  render({name: '已保存的名称'});
  assert.deepEqual(patches, [{goal: '游戏截图'}]);
  assert.equal(fields.name.value, 'cao');
  assert.equal(binding.dirty, true);
  fields.name.value = '草地';
  fields.name.dispatchEvent(new Event('compositionend'));
  fields.name.dispatchEvent(new Event('blur'));
  await binding.flush();
  assert.deepEqual(patches, [{goal: '游戏截图'}, {name: '草地'}]);
  assert.equal(binding.dirty, false);
});

test('写入失败保留草稿，重试发送原文后清除未保存状态', async t => {
  const patches = [];
  const {binding, fields, type, render} = editor(t, patch => {
    patches.push(patch);
    if (patches.length === 1) throw new Error('暂时离线');
  });
  type('constraints', '避开强光');
  await assert.rejects(binding.flush(), /暂时离线/);
  assert.equal(binding.failed, true);
  assert.equal(binding.dirty, true);
  render({constraints: '', goal: '海报'});
  assert.equal(fields.constraints.value, '避开强光');
  await binding.flush();
  assert.deepEqual(patches, [{constraints: '避开强光'}, {constraints: '避开强光'}]);
  assert.equal(binding.failed, false);
  assert.equal(binding.dirty, false);
  assert.equal(fields.goal.value, '海报');
});
