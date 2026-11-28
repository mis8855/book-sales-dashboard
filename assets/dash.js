// 대시보드 페이지(assets/dashboard-body.html)가 쓰는 `dash` 기능을 정적 사이트에서 흉내 낸다.
// 데이터셋은 암호를 푼 CSV 텍스트로 받아 d3.csvParse로 행을 만든다.
(function () {
  const datasets = new Map(); // id -> {status, data, columns, message}
  const calcs = new Map();    // id -> {inputs, fn, cache, key}
  const drawers = new Map();  // name -> fn(el)
  const listeners = [];
  const PARAM_KEYS = ['ref', 'store'];

  const empty = (status, message) => ({ status, data: [], columns: [], message: message || '', refreshing: false, meta: [] });

  function readParams() {
    const q = new URLSearchParams(location.search);
    const out = {};
    for (const k of PARAM_KEYS) if (q.get(k)) out[k] = q.get(k);
    return out;
  }
  let params = readParams();

  function writeParams() {
    const q = new URLSearchParams();
    for (const k of PARAM_KEYS) if (params[k]) q.set(k, params[k]);
    const s = q.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
  }

  function calcData(id) {
    const c = calcs.get(id);
    const ins = c.inputs.map((i) => dash.data(i));
    if (ins.some((d) => d.status === 'error')) return empty('error', '입력 데이터를 불러오지 못했습니다');
    if (!ins.every((d) => d.status === 'ok')) return empty('loading');
    if (c.cache && c.cache.ins.every((d, k) => d === ins[k].data)) return c.cache.result;
    let result;
    try {
      const v = c.fn(...ins.map((d) => d.data));
      const rows = Array.isArray(v) ? v : [];
      result = { status: 'ok', data: v, columns: rows[0] ? Object.keys(rows[0]) : [], message: '', refreshing: false, meta: [] };
    } catch (e) {
      console.error('calc ' + id, e);
      result = empty('error', String(e));
    }
    c.cache = { ins: ins.map((d) => d.data), result };
    return result;
  }

  let scheduled = false;
  function render() {
    scheduled = false;
    for (const name of drawers.keys()) runDraw(name);
    for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } }
  }
  function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(render); } }

  function runDraw(name) {
    const fn = drawers.get(name);
    if (!fn) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      try { fn(el); } catch (e) { console.error('draw ' + name, e); }
    });
  }

  const dash = {
    colors: [],
    data(id) {
      if (calcs.has(id)) return calcData(id);
      return datasets.get(id) || empty('loading');
    },
    calc(id, spec) { calcs.set(id, { inputs: spec.inputs || [], fn: spec.fn, cache: null }); },
    loader() {},
    draw(name, fn) {
      if (fn) { drawers.set(name, fn); runDraw(name); } else runDraw(name);
    },
    onData(fn) { listeners.push(fn); try { fn(); } catch (e) { console.error(e); } },
    params() { return { ...params }; },
    setParams(p) {
      for (const [k, v] of Object.entries(p)) { if (v == null || v === '') delete params[k]; else params[k] = String(v); }
      writeParams(); schedule();
    },
    resetParams() { params = {}; writeParams(); schedule(); },
    refresh() {},
    setLink() {},
    // 사이트 쪽에서 쓰는 함수
    _set(id, csvText) {
      try {
        const rows = d3.csvParse(csvText.replace(/^﻿/, ''));
        datasets.set(id, { status: 'ok', data: rows, columns: rows.columns, message: '', refreshing: false, meta: [] });
      } catch (e) {
        datasets.set(id, empty('error', String(e)));
      }
      schedule();
    },
    _fail(id, msg) { datasets.set(id, empty('error', msg)); schedule(); },
    _render: schedule,
  };

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    dash.colors = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cs.getPropertyValue('--series-' + i).trim());
  }
  readColors();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); schedule(); });

  let lastW = 0;
  addEventListener('resize', () => {
    const w = document.documentElement.clientWidth;
    if (Math.abs(w - lastW) > 4) { lastW = w; schedule(); }
  });

  window.dash = dash;
})();
