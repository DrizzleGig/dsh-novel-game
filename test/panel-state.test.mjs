import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// 只模拟状态和插槽，手动点击刷新。真实面板回调在无 DOM 环境下执行。
async function mount(remote) {
  let loader;
  let Panel;
  let cursor;
  const state = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(init) {
      const slot = cursor++;
      if (!(slot in state)) state[slot] = typeof init === 'function' ? init() : init;
      return [state[slot], value => {
        state[slot] = typeof value === 'function' ? value(state[slot]) : value;
      }];
    },
    useRef: value => react.useState(() => ({ current: value }))[0],
    useEffect() {},
  };
  runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: value => { loader = value; } } },
    setTimeout() {},
  });
  const ctx = {
    remote: { $mount: async () => {} },
    get: key => key === 'remote.gamePanel' ? remote : { register() {} },
    effect: fn => fn(),
    inject: (_, fn) => fn(ctx),
    slots: {
      inject: (_, fn) => fn(),
      register: (def, component) => { if (def.key === 'dsh-novel-game') Panel = component; },
    },
  };
  await loader.factory(() => react).apply(ctx);
  const render = () => {
    cursor = 0;
    return Panel({ sessionId: 'mock', remote });
  };
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    return value && typeof value === 'object' ? [value, ...nodes(value.children)] : [];
  }
  const find = key => nodes(render()).find(({ props, children }) =>
    props.key === key || props['aria-label'] === key || children[0] === key);
  const click = async key => {
    const node = find(key);
    assert.ok(node, '缺少控件 ' + key);
    assert.ok(!node.props.disabled);
    await node.props.onClick();
    await new Promise(resolve => setImmediate(resolve));
  };
  return { click, find, text: () => JSON.stringify(render()) };
}

const defaults = {
  status: async () => ({ list: ['A', 'B'].map(gameId => ({ gameId, title: 'Game' + gameId })) }),
  scenes: async () => ({ items: [], total: 0 }),
};

test('组件模拟：切换游戏后不会显示旧人物，空路径禁止导入', async () => {
  const { click, find, text } = await mount({
    ...defaults,
    characters: async (_, { gameId }) => ({ characters: [{ name: 'Actor' + gameId, quotes: [] }] }),
    glossary: async () => ({ items: [] }),
  });
  await click('刷新');
  await click('cast');
  assert.match(text(), /ActorA/);
  await click('library');
  await click('B');
  await click('cast');
  assert.match(text(), /ActorB/);
  assert.doesNotMatch(text(), /ActorA/);
  await click('library');
  await click('合法持有确认');
  assert.equal(find('导入').props.disabled, true);
});

test('组件模拟：读取第 201–205 句时保留前 200 句', async () => {
  const scene = { sceneId: 'scene1', title: '开场', seq: 0 };
  const offsets = [];
  const { click, find, text } = await mount({
    ...defaults,
    scenes: async () => ({ items: [scene], total: 1 }),
    scene: async (_, { offset }) => {
      offsets.push(offset);
      const lines = Array.from({ length: 205 }, (_, i) => ({ lineId: 'l' + i, text: '台词第' + (i + 1) + '句' }));
      return { scene, total: lines.length, lines: lines.slice(offset, offset + 200), choices: [] };
    },
  });
  await click('刷新');
  await click('story');
  await click('scene1');
  assert.doesNotMatch(text(), /台词第205句/);
  await click('加载更多台词');
  assert.match(text(), /台词第1句/);
  assert.match(text(), /台词第205句/);
  assert.deepEqual(offsets, [0, 200]);
  assert.equal(find('加载更多台词'), undefined);
});
