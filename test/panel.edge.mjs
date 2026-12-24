// Optional browser test. Run with Node 24, Edge and the testing modules described in README.
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, cp, readFile, appendFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { buildSync } = require('esbuild');
const here = fileURLToPath(new URL('.', import.meta.url));
const work = await mkdtemp(path.join(tmpdir(), 'game-edge-'));
const workspace = path.join(work, 'workspace');
const fixture = path.join(work, '雾港');
const shots = process.env.GAME_UI_SHOTS;
await mkdir(workspace);
await cp(path.join(here, 'fixtures/renpy-demo'), fixture, { recursive: true });
const script = path.join(fixture, 'game/script.rpy');
const long = Array.from({ length: 205 }, (_, i) => '    "长场景第' + (i + 1) + '句。"');
await appendFile(script, ['','label night_train:', ...long, ''].join('\n'));
const original = await readFile(script, 'utf8');
if (shots) await mkdir(shots, { recursive: true });
const react = buildSync({
  stdin: { contents: 'window.React=require("react");window.ReactDOM=require("react-dom/client")', resolveDir: here },
  nodePaths: (process.env.NODE_PATH ?? '').split(path.delimiter).filter(Boolean),
  bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text;
// Reuse the installed DSH peer packages, including when supplied via NODE_PATH.
const peers = new Map(['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-typert-protocol']
  .map(s => [s, pathToFileURL(require.resolve(s)).href]));
const hooks = registerHooks({
  resolve(s, context, next) {
    if (peers.has(s)) return { shortCircuit: true, url: peers.get(s) };
    return next(s, context);
  },
});
const { default: Remote } = await import('../lib/remote.js');
hooks.deregister();
// Skip the Cordis service constructor. Keep real remote methods, session lookup and on-disk service.
const remote = Object.create(Remote.prototype);
Object.defineProperty(remote, 'ctx', { value: {
  agents: { get: id => id === 'qa' ? { id } : null }, workingDirectory: { ensure: () => workspace },
} });
const calls = [], errors = [];
let picker = { canceled: true };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
console.log('Edge', browser.version());
const page = await browser.newPage({ viewport: { width: 340, height: 690 }, locale: 'zh-CN' });
page.setDefaultTimeout(35000);
page.on('pageerror', e => errors.push(e.message));
const $ = s => page.locator(s);
const button = name => page.getByRole('button', { name, exact: true });
const tab = name => $('.g-tab').filter({ hasText: name }).click();
const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
try {
  await page.route('**/*', r => r.request().url() === 'https://panel.test/'
    ? r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><style>
      body{margin:0;font:14px "Microsoft YaHei",sans-serif;color:#29343b}
      header{display:flex;align-items:center;justify-content:space-between;height:42px;padding:0 12px}
      main{height:calc(100vh - 42px);overflow:clip}
      </style><header>新对话<div id="launch"></div></header><main></main><div id="hero"></div>` }) : r.abort());
  await page.goto('https://panel.test/');
  await page.exposeFunction('bridge', async (method, id, options) => {
    calls.push([method, options]);
    try {
      const value = method === 'pickPath' ? picker : await remote[method](id, options);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: { message: error.message } };
    }
  });
  await page.addScriptTag({ content: react });
  await page.evaluate(() => {
    window.__ModuleLoader__ = { load: def => { window.plugin = def.factory(() => React); } };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
  });
  await page.addScriptTag({ path: path.join(here, '../client.js') });
  await page.evaluate(async () => {
    const slots = {}, root = ReactDOM.createRoot(document.querySelector('main'));
    let tab;
    const services = {
      sidebarRightTabs: { register: spec => { tab = spec; } },
      sidebarRight: { openTab: kind => {
        const { def, component } = slots['sidebar.right.pane.tab'];
        if (kind !== tab.kind || def.key !== tab.id) throw Error('sidebar registration mismatch');
        root.render(React.createElement(component, def.inject('qa')));
      } },
    };
    const ctx = {
      effect: f => f(), get: k => services[k], inject: (_, f) => f(ctx),
      slots: { inject: (_, f) => f(), register: (def, component) => { slots[def.name] = { def, component }; } },
      remote: { $mount: async contract => {
        services['remote.gamePanel'] = Object.fromEntries(contract.descriptors.map(({ method }) =>
          [method, (id, options) => window.bridge(method, id, options)]));
      } },
    };
    await window.plugin.apply(ctx);
    for (const [selector, name] of [['#launch','conversation.session.header.utilities'], ['#hero','conversation.hero.options']]) {
      const { def, component } = slots[name];
      ReactDOM.createRoot(document.querySelector(selector)).render(React.createElement(component, def.inject('qa')));
    }
  });
  await $('#hero button').click();
  await $('.g-tabs').waitFor();
  await page.evaluate(() => { document.querySelector('#hero').hidden = true; window.scrollTo(0,0); });
  await $('#launch button').press('Enter');
  await $('.g-tabs').waitFor();
  const named = label => page.getByLabel(label, { exact: true });
  const click = name => button(name).click();
  const saved = async () => { await $('.g-progress').waitFor({ state: 'hidden' }); };
  const fits = async () => assert.deepEqual(await page.evaluate(() =>
    [...document.querySelectorAll('[data-gpanel], .g-body')].map(el => el.scrollWidth - el.clientWidth)), [0, 0]);
  await saved();
  await shot('01-launch');
  assert.equal(calls[0][0], 'status');
  for (const name of ['设定','剧情','检索','摘录']) {
    await tab(name);
    await click('前往游戏库');
  }
  assert.equal(calls.length, 1);
  console.log('PASS launch, empty library');
  await click('选择文件夹');
  await saved();
  assert.equal(await named('游戏目录').inputValue(), '');
  await named('游戏目录').fill('invalid');
  await click('探测');
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /绝对路径/);
  picker = { path: fixture, canceled: false };
  await click('选择文件夹');
  await $('.g-quote').waitFor();
  assert.match(await $('.g-quote').innerText(), /雾港小样/);
  assert.equal(await button('导入').isDisabled(), true);
  await page.getByText(/我合法持有/).click();
  assert.equal(await button('导入').isEnabled(), true);
  await named('游戏目录').fill(fixture + '1');
  assert.equal(await named('合法持有确认').isChecked(), false);
  await named('游戏目录').fill(fixture);
  await named('游戏目录').press('Enter');
  await $('.g-quote').waitFor();
  await named('合法持有确认').check();
  await shot('02-import');
  await click('导入');
  await $('.g-card.click').first().waitFor({ timeout: 30000 });
  assert.equal(await $('.g-tab.on').innerText(), '剧情');
  await saved();
  await shot('03-story');
  console.log('PASS picker, path, consent, import, job');
  await tab('游戏库');
  await page.setViewportSize({ width: 280, height: 410 });
  await click('导入游戏');
  await fits();
  await $('.g-card.click').first().scrollIntoViewIfNeeded();
  await shot('04-small');
  await $('.g-card.click').first().press('Enter');
  await click('路线图');
  await $('.g-card.click').first().click();
  await click('返回路线图');
  await click('返回场景');
  await named('筛选场景').fill('stay');
  await $('.g-card.click').filter({hasText:'stay'}).waitFor();
  assert.equal(await $('.g-card.click').count(), 1);
  await named('筛选场景').fill('');
  await saved();
  await fits();
  await page.setViewportSize({ width: 340, height: 690 });
  console.log('PASS compact library, keyboard activation, routes, scene filter');
  await tab('检索');
  await named('检索内容').fill('回头');
  await named('检索内容').press('Enter');
  await $('mark').waitFor();
  assert.equal(await $('mark').first().evaluate(el=>getComputedStyle(el).display),'inline');
  await shot('05-search');
  await $('mark').click();
  await $('.g-target').waitFor();
  assert.match(await $('.g-target').innerText(), /别回头/);
  await $('.g-target').getByText('加批注').click();
  await named('创作批注').fill('她知道来路有危险，但没有说明原因。');
  await named('标签').fill('口吻，伏笔');
  await shot('06-annotate');
  await click('保存摘录');
  await $('.g-toast').waitFor();
  await click('返回检索');
  await $('mark').waitFor();
  await tab('设定');
  await $('.g-quote.click').first().click();
  await click('返回人物');
  await click('词条');
  await click('人物');
  await shot('07-cast');
  await tab('摘录');
  await $('.g-card input[type=checkbox]').first().check();
  await named('写作目标').fill('写一段车站分别，保留艾琳的口吻。');
  await click('预览');
  const preview = await named('参考预览').inputValue();
  for (const phrase of ['别回头','来路有危险','口吻','伏笔','艾琳','start','script.rpy']) assert.ok(preview.includes(phrase), phrase);
  assert.ok(!preview.includes(fixture) && !preview.includes('你留在了原地'));
  await click('复制参考');
  assert.equal(await page.evaluate(() => window.copied), preview);
  await saved();
  await shot('08-reference');
  await click('查看原句');
  await click('返回摘录');
  await click('导出三件套');
  await page.getByText(/-story\.md$/).waitFor();
  console.log('PASS search, original line, notes, cast, preview, copy, export');
  await tab('检索');
  await named('检索内容').fill('第205句');
  await click('搜索');
  await $('mark').click();
  await $('.g-target').waitFor();
  assert.match(await $('.g-target').innerText(), /长场景第205句/);
  await click('加载前文');
  await page.getByText('长场景第1句。', {exact:true}).waitFor();
  assert.equal(await $('.g-line').count(), 205);
  await click('返回检索');
  console.log('PASS long scene, jump to 205 and prepend earlier lines');
  await click('底色');
  await click('夜行');
  await tab('剧情');
  await $('.g-card.click').filter({hasText:'start'}).click();
  await shot('09-dark');
  await click('剧透到此');
  await button('恢复全部剧情').waitFor();
  await saved();
  assert.equal(await $('.g-card.click').filter({hasText:'start'}).count(), 1);
  assert.equal(await $('.g-card.click').filter({hasText:'chase'}).count(), 0);
  await click('恢复全部剧情');
  await saved();
  await tab('任务');
  await fits();
  assert.equal(await readFile(script, 'utf8'), original);
  assert.deepEqual(errors, []);
  console.log('PASS theme, spoiler, task, no uncaught browser errors');
} catch (e) {
  console.error(e.message);
  console.error('Panel:', (await $('main').innerText()).slice(0, 420), errors);
  await shot('failure');
  throw e;
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true, maxRetries: 3 });
}
