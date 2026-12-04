const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../zhangcheng/rank.js'), 'utf8');

function setup(board, previous, deny = false) {
  const uploads = [], reads = [], timers = new Map(), nodes = new Map();
  let timerIndex = 0, now = 100000;
  const events = {};
  function node() {
    return {open: false, children: [], textContent:'', addEventListener() {},
      showModal() { this.open = true; }, close() { this.open = false; },
      appendChild(child) { this.children.push(child); }};
  }
  const document = {hidden:false, createElement:node,
    getElementById(id) { if (!nodes.has(id)) nodes.set(id,node()); return nodes.get(id); },
    addEventListener(name, fn) { events[name] = fn; }};
  const api = {
    async getMyRank(args) { reads.push(args); return {status:'EXACT',rank:98,score:previous}; },
    async getRankList(args) { reads.push(args); return {data:[{rank:1,score:174456,nickname:'玩家'}]}; },
    async submitScore(args) { if (deny) throw {errCode:1005}; uploads.push(args); previous=Math.max(previous,args.score); return {score:previous}; }
  };
  const window = {ARCADE_GAME:{name:'测试',board},addEventListener(){},
    xhs:{launchOptions:{miniToolEnv:{buildVersion:9510000}},miniTool:api}};
  const setTimer = fn => {const id=++timerIndex;timers.set(id,fn);return id;};
  vm.runInNewContext(source,{window,document, Date:{now:()=>now},setTimeout:setTimer,
    clearTimeout:id=>timers.delete(id), setInterval:()=>0, clearInterval(){}});
  return {rank:window.ArcadeRanking,uploads,reads,nodes,
    async advance() {now+=31000;const fns=Array.from(timers.values());timers.clear();for(const f of fns) await f();await new Promise(setImmediate);}};
}
test('automatic submission keeps the historical record and sends the absolute score only to its game',async()=>{
  for (const board of [3,5]) {
    const app=setup(board,174456); await new Promise(setImmediate);
    app.rank.observe(100); app.rank.observe(104); await app.advance();
    assert.deepEqual(app.uploads.map(x=>[x.board,x.score]), [[board,104]]);
    app.rank.observe(106); await app.rank.flush(true);
    assert.equal(app.uploads.length,1);
    await app.nodes.get('rank-btn').onclick();
    assert.deepEqual(app.reads.map(x=>[x.board,x.period]),[[board,'all'],[board,'all']]);
    assert.match(app.nodes.get('rank-mine').textContent,/174456/);
  }
});
test('unknown historic board binding never writes to any board',async()=>{
  const app=setup(null,8748); await new Promise(setImmediate);
  app.rank.observe(20000); await app.rank.flush(true);
  assert.equal(app.uploads.length,0);
  assert.equal(app.nodes.get('rank-btn').hidden,true);
});
test('a denied permission disables native score upload',async()=>{
  const app=setup(2,0,true); await new Promise(setImmediate);
  app.rank.observe(200); await app.rank.flush(true);
  assert.equal(app.uploads.length,0);
  assert.equal(app.nodes.get('rank-btn').hidden,true);
});
