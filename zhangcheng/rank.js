/* The same adapter is used by both games. Platform board numbers are permanent. */
(function () {
  'use strict';
  const game = window.ARCADE_GAME;
  const panel = document.getElementById('rank-dialog');
  const trigger = document.getElementById('rank-btn');
  const list = document.getElementById('rank-list');
  const status = document.getElementById('rank-status');
  const mine = document.getElementById('rank-mine');
  const xhs = window.xhs;
  const api = xhs && xhs.miniTool;
  const board = game.board;
  const mapped = Number.isInteger(board) && board >= 1 && board <= 5;
  const refreshMs = 30000;
  let enabled = false, maxPlayed = 0, acknowledged = 0, upload = null;
  let submitTimer = 0, nextAttempt = 0, refreshTimer = 0, reading = null;
  let cached = null, fetchedAt = 0, blocked = false;

  function code(error) { return Number(error && error.errCode); }
  async function available() {
    if (!api || !['getRankList','getMyRank','submitScore'].every(k => typeof api[k] === 'function')) return false;
    let options = xhs.launchOptions;
    function version(o) {
      const env = o && o.miniToolEnv;
      const raw = env && env.buildVersion;
      return /^[1-9]\d{6,}$/.test(String(raw)) ? Math.floor(Number(raw) / 1000) : 0;
    }
    if (!version(options) && typeof api.getLaunchOptions === 'function') options = await api.getLaunchOptions();
    return version(options) >= 9510;
  }
  function schedule(delay) {
    if (!enabled || blocked || upload || submitTimer || maxPlayed <= acknowledged) return;
    submitTimer = setTimeout(() => { submitTimer = 0; flush(); }, Math.max(delay, nextAttempt - Date.now()));
  }
  async function flush(force) {
    if (!enabled || blocked || maxPlayed <= acknowledged) return;
    if (upload) return upload;
    clearTimeout(submitTimer); submitTimer = 0;
    if (!force && Date.now() < nextAttempt) { schedule(0); return; }
    const score = maxPlayed;
    upload = Promise.resolve().then(async () => {
      try {
        const reply = await api.submitScore({board, score});
        if (!reply || !Number.isFinite(reply.score) || reply.score < score) throw new Error('Unconfirmed score');
        acknowledged = Math.max(acknowledged, reply.score);
        nextAttempt = Date.now() + refreshMs;
        if (panel.open) mine.textContent = '我的最高分 ' + acknowledged + ' 分';
      } catch (err) {
        if (code(err) === 1005) { blocked = true; trigger.hidden = true; }
        nextAttempt = Date.now() + refreshMs;
        if (panel.open) status.textContent = '成绩同步暂未完成';
      } finally { upload = null; }
    });
    await upload;
    schedule(refreshMs);
  }
  function observe(score) {
    if (!Number.isSafeInteger(score) || score <= maxPlayed) return;
    maxPlayed = score;
    schedule(refreshMs);
  }
  function render(data) {
    list.textContent = '';
    data.rows.forEach(row => {
      const li = document.createElement('li');
      [String(row.rank),row.nickname || '小红薯',String(row.score) + ' 分'].forEach(value => {
        const span = document.createElement('span'); span.textContent = value; li.appendChild(span);
      });
      list.appendChild(li);
    });
    const me = data.me;
    mine.textContent = me.status === 'EXACT' ? '我的排名  第 ' + me.rank + ' 名 · ' + me.score + ' 分'
      : me.status === 'OVER_LIMIT' ? '我的排名  500 名以后' : '暂无我的上榜成绩';
    status.textContent = data.rows.length ? '' : '暂无上榜成绩';
  }
  async function refresh() {
    if (!enabled || blocked || !panel.open || document.hidden) return;
    if (cached && Date.now()-fetchedAt < refreshMs) { render(cached); return; }
    if (reading) return reading;
    reading = Promise.resolve().then(async () => {
      try {
        const values = await Promise.all([api.getRankList({board,period:'all'}),api.getMyRank({board,period:'all'})]);
        if (!values[0] || !Array.isArray(values[0].data) || !values[1] || !values[1].status) throw new Error('Incomplete rankings');
        cached = {rows:values[0].data,me:values[1]}; fetchedAt = Date.now();
        if (values[1].status === 'EXACT' && Number.isFinite(values[1].score)) acknowledged = Math.max(acknowledged,values[1].score);
        if (panel.open) render(cached);
      } catch (err) {
        if (code(err) === 1005) { blocked = true; trigger.hidden = true; }
        if (panel.open) status.textContent = '榜单暂未加载，可稍后重试';
      } finally { reading = null; }
    });
    return reading;
  }
  document.getElementById('rank-close').onclick = () => panel.close();
  panel.addEventListener('close', () => { clearInterval(refreshTimer); refreshTimer=0; });
  trigger.onclick = async () => {
    if (panel.open) return;
    document.getElementById('rank-title').textContent = '合成' + game.name + ' · 总积分榜';
    status.textContent = ''; mine.textContent = ''; list.textContent = '';
    panel.showModal();
    if (!api) {
      mine.textContent = '本机最高分 ' + Number(document.getElementById('best').textContent || 0) + ' 分';
      status.textContent = '在小红书小工具中可查看玩家总榜'; return;
    }
    if (!enabled) { status.textContent = '当前榜单暂不可用'; return; }
    if (cached) render(cached); else status.textContent = '正在读取榜单…';
    refreshTimer = setInterval(refresh, refreshMs);
    await flush(true); await refresh();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush(true);
    else { schedule(1000); if (panel.open) refresh(); }
  });
  window.addEventListener('pagehide', () => flush(true));
  window.ArcadeRanking = {observe, flush};
  if (api) {
    trigger.hidden = true;
    available().then(ok => {
      enabled = ok && mapped;
      trigger.hidden = !enabled;
      if (enabled) schedule(1000);
    }).catch(() => {});
  }
})();
