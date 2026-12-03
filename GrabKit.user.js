// ==UserScript==
// @name         GrabKit
// @namespace    local.mplay82.selftest
// @version      5.4.3
// @author       贾黛玉
// @description  多站点工具：萌玩ACG 会员资源直链、搜书吧/Discuz 附件转直链、尚香书苑 每日签到与推广注册。头像球菜单切换。
// @match        *://*/*
// @noframes
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  /* ==================== 配置 ==================== */
  const DL_HOSTS = ['pan2-mplay.xyz', 'mplaypan3.com', 'mplaypan4.com', 'mplaypan5.com'];
  const KEY_FALLBACK = '9f4b2f7a8d1c3e5b7a9c0d2f4e6b8a1c3d5f7b9a0c2e4d6f8a1b3c5d7e9f0a2c';
  const OPEN_GAP = 1100;
  const REPLY_TEXT = '感谢分享，支持一下！';

  const AUTHOR = {
    name: '贾黛玉',
    // 头像地址 base64 存放，源码里不出现号码
    avatarB64: 'aHR0cHM6Ly9xMS5xbG9nby5jbi9nP2I9cXEmbms9MjA2ODE2Mjg5NyZzPTEwMA=='
  };
  const avatarUrl = () => { try { return atob(AUTHOR.avatarB64); } catch (e) { return ''; } };

  const LS = {
    host: 'dlh_host',
    reply: 'dlh_auto_reply',
    agreed: 'dlh_agreed',
    posBtn: 'dlh_pos_btn',
    posPanel: 'dlh_pos_panel',
    splashed: 'dlh_splashed'
  };
  const SS_REPLIED = 'dlh_replied';

  /* ==================== 状态 ==================== */
  let hostIndex = readHost();
  let keyPromise = null;
  let panel = null;
  let mode = null;
  let escBound = false;
  let toastTimer = null;
  let shadow = null;
  let splashed = false;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const td = new TextDecoder();
  const $ = sel => (shadow ? shadow.querySelector(sel) : null);

  function readHost() {
    const v = parseInt(localStorage.getItem(LS.host) || '0', 10);
    return (v >= 0 && v < DL_HOSTS.length) ? v : 0;
  }

  /* ==================== DOM 工具 ==================== */
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    kids.forEach(k => n.append(k && k.nodeType ? k : document.createTextNode(k == null ? '' : String(k))));
    return n;
  }

  function toast(msg) {
    ensureUI();
    let t = $('#dlh-toast');
    if (!t) { t = el('div', { id: 'dlh-toast' }); shadow.append(t); }
    t.classList.add('show');
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  async function copy(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || '已复制');
    } catch (e) {
      const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0' });
      ta.value = text;
      (shadow || document.body).append(ta);
      ta.select();
      try { document.execCommand('copy'); toast(okMsg || '已复制'); }
      catch (e2) { toast('复制失败，请手动选中'); }
      ta.remove();
    }
  }

  async function fetchWithRetry(url, retry) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    } catch (e) {
      if (retry > 0) { await sleep(600); return fetchWithRetry(url, retry - 1); }
      throw e;
    }
  }

  const b64 = s => {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    const p = s.length % 4;
    if (p) s += '='.repeat(4 - p);
    const bin = atob(s);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  };

  async function openAll(urls, onProgress) {
    if (!urls.length) { toast('没有可下载的链接'); return; }
    let blocked = 0;
    for (let i = 0; i < urls.length; i++) {
      if (onProgress) onProgress('正在打开 ' + (i + 1) + ' / ' + urls.length);
      const w = window.open(urls[i], '_blank');
      if (!w) blocked++;
      await sleep(OPEN_GAP);
    }
    if (onProgress) onProgress('已发出 ' + urls.length + ' 个下载');
    if (blocked) toast(blocked + ' 个被浏览器拦截，请允许本站弹窗或改用「复制链接」');
  }

  /* ==================== 拖动 + 位置记忆 ==================== */
  function dragify(handle, target, key) {
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false, moved = false;
    const pt = e => (e.touches && e.touches[0]) || e;

    function down(e) {
      if (e.type === 'mousedown' && e.button !== 0) return;
      const r = target.getBoundingClientRect();
      const p = pt(e);
      target.style.left = r.left + 'px';
      target.style.top = r.top + 'px';
      target.style.right = 'auto';
      target.style.bottom = 'auto';
      sx = p.clientX; sy = p.clientY; ox = r.left; oy = r.top;
      dragging = true; moved = false;
      target.classList.add('dragging');
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
      document.addEventListener('touchmove', move, { passive: false });
      document.addEventListener('touchend', up);
    }

    function move(e) {
      if (!dragging) return;
      const p = pt(e);
      const dx = p.clientX - sx, dy = p.clientY - sy;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      const w = target.offsetWidth, h = target.offsetHeight;
      const x = Math.min(Math.max(6, ox + dx), window.innerWidth - w - 6);
      const y = Math.min(Math.max(6, oy + dy), window.innerHeight - h - 6);
      target.style.left = x + 'px';
      target.style.top = y + 'px';
      if (e.cancelable) e.preventDefault();
    }

    function up() {
      if (!dragging) return;
      dragging = false;
      target.classList.remove('dragging');
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', up);
      if (moved) {
        target.dataset.dragged = '1';
        setTimeout(() => { try { delete target.dataset.dragged; } catch (e) {} }, 60);
      }
      const r = target.getBoundingClientRect();
      try { localStorage.setItem(key, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top) })); } catch (e) {}
    }

    handle.addEventListener('mousedown', down);
    handle.addEventListener('touchstart', down, { passive: true });
  }

  function restorePos(node, key) {
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    if (!pos || typeof pos.x !== 'number') return;
    const w = node.offsetWidth || 320, h = node.offsetHeight || 120;
    node.style.left = Math.min(Math.max(6, pos.x), window.innerWidth - w - 6) + 'px';
    node.style.top = Math.min(Math.max(6, pos.y), window.innerHeight - h - 6) + 'px';
    node.style.right = 'auto';
    node.style.bottom = 'auto';
  }

  /* ==================== 样式（Shadow DOM 内，不会被站点污染） ==================== */
  const CSS = `
  :host{all:initial}
  *,*::before,*::after{box-sizing:border-box}
  button{font-family:inherit;line-height:1.2}

  #dlh-btn{position:fixed;right:20px;bottom:20px;z-index:2;pointer-events:auto;width:66px;height:66px;padding:0;
    border:0;border-radius:50%;background:transparent;cursor:grab;
    user-select:none;-webkit-user-select:none;appearance:none;
    box-shadow:0 14px 34px rgba(124,92,255,.42);
    transition:transform .18s cubic-bezier(.2,.9,.3,1.2),box-shadow .18s}
  #dlh-btn .spin-ring{position:absolute;inset:0;border-radius:50%;
    background:conic-gradient(from 0deg,#7c5cff,#22d3ee,#7c5cff,#7c5cff);
    animation:dlhSpin 5.5s linear infinite}
  #dlh-btn .av-wrap{position:absolute;inset:3px;border-radius:50%;overflow:hidden;background:#0b0b13;
    box-shadow:0 0 0 1px rgba(255,255,255,.12) inset}
  #dlh-btn:hover{transform:translateY(-2px) scale(1.06);box-shadow:0 18px 44px rgba(34,211,238,.5)}
  #dlh-btn:hover .spin-ring{animation-duration:2.2s}
  #dlh-btn.dragging{cursor:grabbing;transform:scale(.95);transition:none}
  #dlh-btn.busy .spin-ring{animation-duration:1.1s}
  #dlh-btn.busy .av-wrap{opacity:.6}

  #dlh-panel{position:fixed;right:20px;bottom:96px;z-index:2;pointer-events:auto;width:440px;max-width:92vw;max-height:74vh;
    display:flex;flex-direction:column;overflow:hidden;color:#eef0ff;border-radius:20px;
    background:linear-gradient(160deg,rgba(30,30,48,.88),rgba(14,14,24,.94));
    -webkit-backdrop-filter:blur(22px) saturate(1.6);backdrop-filter:blur(22px) saturate(1.6);
    border:1px solid rgba(255,255,255,.1);
    box-shadow:0 28px 70px rgba(0,0,0,.6),0 0 60px rgba(124,92,255,.12),0 1px 0 rgba(255,255,255,.12) inset;
    font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;
    animation:dlhPop .24s cubic-bezier(.2,.9,.3,1.35)}
  @keyframes dlhPop{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}
  #dlh-panel::before{content:'';position:absolute;left:0;right:0;top:0;height:1px;pointer-events:none;
    background:linear-gradient(90deg,transparent,rgba(124,92,255,.95),rgba(34,211,238,.85),transparent)}
  #dlh-panel.dragging{animation:none;box-shadow:0 34px 90px rgba(0,0,0,.7)}

  #dlh-panel .hd{display:flex;align-items:center;gap:11px;padding:15px 16px 13px;cursor:grab;user-select:none;-webkit-user-select:none;
    background:linear-gradient(180deg,rgba(124,92,255,.18),transparent)}
  #dlh-panel .hd:active{cursor:grabbing}
  #dlh-panel .dot{width:9px;height:9px;border-radius:50%;flex:none;
    background:radial-gradient(circle at 30% 30%,#8ef7ff,#7c5cff 70%);
    box-shadow:0 0 14px rgba(34,211,238,.9);animation:dlhPulse 2.4s ease-in-out infinite}
  @keyframes dlhPulse{50%{transform:scale(1.4);opacity:.6}}
  #dlh-panel .hd .tt{flex:1;min-width:0}
  #dlh-panel .hd .tt b{display:block;font-size:14.5px;font-weight:700;letter-spacing:.2px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#eef0ff}
  #dlh-panel .hd .tt small{display:block;color:#9aa0c0;font-size:11.5px;letter-spacing:.4px;margin-top:1px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #dlh-panel .ava{position:relative;width:30px;height:30px;flex:none;border-radius:50%}
  #dlh-panel .ava .live{position:absolute;right:-1px;bottom:-1px;width:9px;height:9px;border-radius:50%;
    background:#22c55e;border:2px solid #12121a;box-shadow:0 0 8px rgba(34,197,94,.85)}
  #dlh-panel .ava .live.err{background:#f43f5e;box-shadow:0 0 8px rgba(244,63,94,.85)}
  #dlh-panel .hd .x{width:28px;height:28px;flex:none;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);
    color:#eef0ff;border-radius:9px;cursor:pointer;font-size:15px;line-height:1;transition:.18s;padding:0}
  #dlh-panel .hd .x:hover{transform:rotate(90deg);background:rgba(255,255,255,.14)}

  #dlh-panel .bar{display:flex;align-items:center;gap:8px;padding:0 16px 10px;color:#9aa0c0;font-size:12px;letter-spacing:.3px}
  #dlh-panel .bar button{margin-left:auto;background:rgba(124,92,255,.16);border:1px solid rgba(124,92,255,.42);
    color:#cfc7ff;border-radius:8px;padding:4px 10px;font-size:11.5px;cursor:pointer;transition:.16s}
  #dlh-panel .bar button:hover{background:rgba(124,92,255,.3)}

  #dlh-panel .list{overflow:auto;padding:2px 12px 12px;scrollbar-width:thin}
  #dlh-panel .list::-webkit-scrollbar{width:8px}
  #dlh-panel .list::-webkit-scrollbar-thumb{background:rgba(124,92,255,.42);border-radius:8px}
  #dlh-panel .list::-webkit-scrollbar-track{background:transparent}
  #dlh-panel a.item{position:relative;display:flex;align-items:center;gap:12px;padding:11px 13px;margin:7px 0;
    border-radius:14px;text-decoration:none;color:#eef0ff;
    background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07);
    transition:transform .16s,background .16s,border-color .16s}
  #dlh-panel a.item::before{content:'';position:absolute;left:0;top:14%;bottom:14%;width:2px;border-radius:2px;
    background:linear-gradient(#7c5cff,#22d3ee);opacity:0;transition:opacity .16s}
  #dlh-panel a.item:hover{transform:translateX(2px);background:rgba(124,92,255,.14);border-color:rgba(124,92,255,.42)}
  #dlh-panel a.item:hover::before{opacity:1}
  #dlh-panel a.item .ver{flex:none;min-width:52px;font-size:12px;font-weight:700;letter-spacing:.3px;color:#bdb3ff}
  #dlh-panel a.item .name{flex:1;font-size:13px;word-break:break-all;color:#eef0ff;opacity:.94}
  #dlh-panel a.item .go{flex:none;padding:6px 13px;border-radius:10px;font-size:12.5px;font-weight:800;color:#0b0b12;
    background:linear-gradient(135deg,#7c5cff,#22d3ee);box-shadow:0 6px 16px rgba(34,211,238,.25)}

  #dlh-panel .foot{display:flex;gap:10px;padding:12px 14px 14px;border-top:1px solid rgba(255,255,255,.09)}
  #dlh-panel .foot button{flex:1;padding:10px;border-radius:12px;cursor:pointer;font-size:13.5px;font-weight:600;
    color:#d9d7ff;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.13);transition:.16s}
  #dlh-panel .foot button:hover{transform:translateY(-1px);background:rgba(255,255,255,.11)}
  #dlh-panel .foot button.main{color:#0b0b12;font-weight:800;border:0;
    background:linear-gradient(135deg,#7c5cff,#22d3ee);box-shadow:0 12px 26px rgba(124,92,255,.38)}

  #dlh-panel details{margin:0 16px 12px;font-size:12.5px;color:#9aa0c0}
  #dlh-panel details summary{cursor:pointer;outline:none}
  #dlh-panel details pre{white-space:pre-wrap;max-height:150px;overflow:auto;margin:8px 0 0;padding:10px;
    border-radius:10px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.06);color:#d7d9f0}
  #dlh-panel .err{padding:0 16px 16px;color:#ff9db1;font-size:12.5px;word-break:break-all;line-height:1.7;white-space:pre-wrap}

  #dlh-toast{position:fixed;right:20px;bottom:132px;z-index:9;pointer-events:none;max-width:70vw;padding:10px 16px;border-radius:12px;
    background:rgba(18,18,28,.94);color:#eef0ff;border:1px solid rgba(124,92,255,.35);
    font:13px/1.45 -apple-system,"Microsoft YaHei",system-ui,sans-serif;
    box-shadow:0 16px 40px rgba(0,0,0,.5);opacity:0;transform:translateY(8px);transition:.2s;
    -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
  #dlh-toast.show{opacity:1;transform:none}

  /* ===== 免责说明 ===== */
  #dlh-mask{position:fixed;inset:0;z-index:10;pointer-events:auto;display:flex;align-items:center;justify-content:center;
    background:rgba(6,6,12,.72);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);animation:dlhFade .2s ease}
  @keyframes dlhFade{from{opacity:0}to{opacity:1}}
  #dlh-mask .card{width:470px;max-width:92vw;padding:1px;border-radius:22px;
    background:linear-gradient(135deg,rgba(124,92,255,.9),rgba(34,211,238,.75));
    box-shadow:0 40px 100px rgba(0,0,0,.7)}
  #dlh-mask .inner{border-radius:21px;padding:22px;background:linear-gradient(160deg,#141420,#0b0b13);color:#eef0ff;
    font:14px/1.7 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif}
  #dlh-mask .head{display:flex;align-items:center;gap:13px;margin-bottom:14px}
  #dlh-mask .logo{width:42px;height:42px;flex:none;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#7c5cff,#22d3ee);color:#0b0b12;font-weight:900;
    box-shadow:0 0 18px rgba(124,92,255,.45)}
  #dlh-mask h3{margin:0;font-size:16.5px;letter-spacing:.4px;color:#eef0ff;font-weight:700}
  #dlh-mask .sub{margin:2px 0 0;color:#9aa0c0;font-size:11.5px;letter-spacing:.6px}
  #dlh-mask .body{height:190px;overflow:auto;padding:14px;border-radius:14px;font-size:12.8px;line-height:1.85;
    color:#c9cbe6;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07)}
  #dlh-mask .body::-webkit-scrollbar{width:8px}
  #dlh-mask .body::-webkit-scrollbar-thumb{background:rgba(124,92,255,.45);border-radius:8px}
  #dlh-mask .body p{margin:0 0 10px}
  #dlh-mask .end{text-align:center;color:#6e7391;font-size:11.5px;letter-spacing:2px;margin:6px 0 2px}
  #dlh-mask .tip{font-size:12px;color:#7b81a3;margin:10px 0 6px;text-align:center;background:none;border:0;padding:0}
  #dlh-mask .tip.ok{color:#7ee0a8}
  #dlh-mask label{display:flex;align-items:center;gap:9px;font-size:12.5px;color:#c3c6e2;margin:10px 0 12px;
    background:none;border:0;padding:0;cursor:pointer;user-select:none}
  #dlh-mask input[type=checkbox]{width:16px;height:16px;flex:none;margin:0;display:inline-block;visibility:visible;opacity:1;
    accent-color:#7c5cff;cursor:pointer;-webkit-appearance:checkbox;appearance:auto}
  #dlh-mask button{width:100%;padding:12px;border-radius:13px;border:0;cursor:pointer;font-size:14px;font-weight:800;
    color:#0b0b12;background:linear-gradient(135deg,#7c5cff,#22d3ee);transition:.18s;letter-spacing:.3px;appearance:none}
  #dlh-mask button:disabled{opacity:.42;cursor:not-allowed;filter:grayscale(.35)}
  #dlh-mask button.ghost{margin-top:9px;background:transparent;color:#8f93b4;font-weight:600;
    border:1px solid rgba(255,255,255,.12)}
  #dlh-mask button.ghost:hover{color:#c8cbe8}

  /* ===== 头像 ===== */
  .av{width:100%;height:100%;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#7c5cff,#22d3ee);color:#0b0b12;font-weight:900;letter-spacing:0}
  .av img{width:100%;height:100%;object-fit:cover;display:block}
  .av.fb img{display:none}

  /* ===== 启动界面 ===== */
  #dlh-splash{position:fixed;inset:0;z-index:12;pointer-events:auto;display:flex;align-items:center;justify-content:center;
    background:rgba(6,6,14,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);animation:dlhFade .22s ease}
  #dlh-splash .card{position:relative;width:320px;max-width:92vw;padding:32px 26px 20px;text-align:center;border-radius:24px;
    background:linear-gradient(160deg,rgba(34,34,54,.97),rgba(11,11,19,.99));
    border:1px solid rgba(255,255,255,.1);
    box-shadow:0 40px 100px rgba(0,0,0,.72),0 0 90px rgba(124,92,255,.2),0 1px 0 rgba(255,255,255,.14) inset;
    font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;color:#eef0ff;
    animation:dlhPop .34s cubic-bezier(.2,.9,.3,1.3)}
  #dlh-splash .ring{position:relative;width:96px;height:96px;margin:0 auto 18px;padding:2.5px;border-radius:50%;
    background:conic-gradient(from 0deg,#7c5cff,#22d3ee,#7c5cff);
    box-shadow:0 0 34px rgba(124,92,255,.55);animation:dlhSpin 4.5s linear infinite}
  @keyframes dlhSpin{to{transform:rotate(360deg)}}
  #dlh-splash .ring-inner{width:100%;height:100%;border-radius:50%;overflow:hidden;background:#0b0b13}
  #dlh-splash .ring-inner .av{animation:dlhSpinBack 4.5s linear infinite}
  @keyframes dlhSpinBack{to{transform:rotate(-360deg)}}
  #dlh-splash .ttl{font-size:21px;font-weight:900;letter-spacing:.6px;line-height:1.3;
    background:linear-gradient(135deg,#d9d1ff,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  #dlh-splash .sub{margin-top:5px;color:#9aa0c0;font-size:11.5px;letter-spacing:1.2px;text-transform:uppercase}
  #dlh-splash .by{margin-top:14px;font-size:12.5px;color:#c3c6e2}
  #dlh-splash .by b{color:#a99cff;font-weight:700}
  #dlh-splash .bar{height:3px;margin-top:22px;border-radius:3px;background:rgba(255,255,255,.09);overflow:hidden}
  #dlh-splash .bar i{display:block;height:100%;width:0;border-radius:3px;
    background:linear-gradient(90deg,#7c5cff,#22d3ee);animation:dlhFill 3.05s cubic-bezier(.25,.8,.35,1) forwards}
  @keyframes dlhFill{to{width:100%}}

  /* ===== 功能菜单 ===== */
  #dlh-menu{position:fixed;z-index:3;pointer-events:auto;width:274px;padding:10px;border-radius:18px;
    background:linear-gradient(160deg,rgba(30,30,48,.94),rgba(14,14,24,.97));
    -webkit-backdrop-filter:blur(22px) saturate(1.6);backdrop-filter:blur(22px) saturate(1.6);
    border:1px solid rgba(255,255,255,.1);
    box-shadow:0 26px 64px rgba(0,0,0,.62),0 0 50px rgba(124,92,255,.14),0 1px 0 rgba(255,255,255,.12) inset;
    font:14px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;color:#eef0ff;
    animation:dlhPop .2s cubic-bezier(.2,.9,.3,1.3)}
  #dlh-menu .mh{display:flex;align-items:center;gap:10px;padding:4px 6px 10px}
  #dlh-menu .mh .mini{width:34px;height:34px;flex:none;border-radius:50%;overflow:hidden;background:#0b0b13;
    box-shadow:0 0 0 1.5px rgba(124,92,255,.55),0 0 14px rgba(124,92,255,.35)}
  #dlh-menu .mh .nm{flex:1;min-width:0}
  #dlh-menu .mh .nm b{display:block;font-size:14px;font-weight:800;letter-spacing:.5px}
  #dlh-menu .mh .nm small{display:block;font-size:10.5px;color:#8f93b4;letter-spacing:.8px;margin-top:1px}
  #dlh-menu .item{display:flex;align-items:center;gap:12px;margin-top:6px;padding:11px 12px;border-radius:14px;
    cursor:pointer;background:rgba(255,255,255,.035);border:1px solid transparent;
    transition:transform .16s,background .16s,border-color .16s}
  #dlh-menu .item:hover{background:rgba(124,92,255,.16);border-color:rgba(124,92,255,.45);transform:translateX(2px)}
  #dlh-menu .item.dis{opacity:.55}
  #dlh-menu .item.dis:hover{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08);transform:none}
  #dlh-menu .ico{width:38px;height:38px;flex:none;border-radius:12px;display:flex;align-items:center;justify-content:center;
    font-size:18px;background:linear-gradient(135deg,rgba(124,92,255,.38),rgba(34,211,238,.26));
    border:1px solid rgba(255,255,255,.1)}
  #dlh-menu .tx{flex:1;min-width:0}
  #dlh-menu .tx b{display:block;font-size:13.5px;font-weight:700}
  #dlh-menu .tx small{display:block;font-size:11.5px;color:#8f93b4;margin-top:1px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #dlh-menu .arw{flex:none;color:#6e7391;font-size:16px}
  `;

  /* ==================== Shadow 挂载点 ==================== */
  function ensureUI() {
    if (shadow) return shadow;
    const host = document.createElement('div');
    host.id = 'dlh-host';
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;';
    document.body.append(host);
    shadow = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = CSS;
    shadow.append(st);
    return shadow;
  }

  function closePanel() { if (panel) { panel.remove(); panel = null; } }

  function show(node) {
    ensureUI();
    closePanel();
    panel = node;
    shadow.append(panel);
    dragify(node.querySelector('.hd'), node, LS.posPanel);
    requestAnimationFrame(() => restorePos(node, LS.posPanel));
    if (!escBound) {
      escBound = true;
      document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
    }
  }

  function setBusy(on) {
    const b = $('#dlh-btn');
    if (b) b.classList.toggle('busy', !!on);
  }

  /* ==================== 头像 / 启动界面 ==================== */
  function avatarEl(size) {
    const holder = el('div', { class: 'av' });
    holder.style.fontSize = Math.round(size * 0.42) + 'px';
    const img = el('img', { src: avatarUrl(), alt: '', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => {
      holder.classList.add('fb');
      holder.textContent = '贾';
    });
    holder.append(img);
    return holder;
  }

  function showSplash(done) {
    ensureUI();
    if ($('#dlh-splash') || splashed) { if (done) done(); return; }
    // 启动动画只播一次（永久记住），之后静默
    try {
      if (localStorage.getItem(LS.splashed) === '1') { splashed = true; if (done) done(); return; }
      localStorage.setItem(LS.splashed, '1');
    } catch (e) {}
    splashed = true;

    const mask = el('div', { id: 'dlh-splash' },
      el('div', { class: 'card' },
        el('div', { class: 'ring' },
          el('div', { class: 'ring-inner' }, avatarEl(96))
        ),
        el('div', { class: 'ttl' }, 'GrabKit'),
        el('div', { class: 'sub' }, 'download helper'),
        el('div', { class: 'by' }, '作者 ', el('b', null, AUTHOR.name)),
        el('div', { class: 'bar' }, el('i'))
      )
    );
    shadow.append(mask);

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      mask.style.transition = 'opacity .3s ease';
      mask.style.opacity = '0';
      setTimeout(() => { mask.remove(); if (done) done(); }, 300);
    };
    setTimeout(close, 3200);
  }

  /* ==================== 免责说明 ==================== */
  function showAgreement(onAgree) {
    ensureUI();
    if ($('#dlh-mask')) return;

    const body = el('div', { class: 'body' },
      el('p', { style: 'margin:0 0 10px;padding:9px 11px;border-radius:9px;background:rgba(255,200,87,.10);border:1px solid rgba(255,200,87,.35);color:#ffd77a;font-weight:600;line-height:1.7' },
        '⚠ 本脚本仅供技术测试与学习交流使用，禁止用于任何商业用途或非法目的。'),
      el('p', { style: 'margin:0 0 12px;padding:9px 11px;border-radius:9px;background:rgba(255,110,110,.10);border:1px solid rgba(255,110,110,.35);color:#ffb3b3;font-weight:600;line-height:1.7' },
        '⚠ 如本脚本或相关测试内容侵犯了任何一方的合法权益、违反了相关规定，请立即联系我们，我们会在收到通知后第一时间删除并停止使用。'),
      el('p', null, '本脚本由站点运营者用于自有站点的功能与安全自测，请勿用于你无权测试的第三方站点。'),
      el('p', null, '脚本产生的下载链接来自站点自身公开接口，仅用于验证「会员权限校验是否到位」这一安全问题；请勿传播、转售或用于任何商业用途。'),
      el('p', null, '下载的文件著作权归原作者与发布方所有。测试完成后请及时删除本地副本，并遵守站点用户协议与所在地法律法规。'),
      el('p', null, '本脚本不收集、不上传任何数据：不读取你的账号密码，不发送统计信息，所有解密、解析、下载链接生成都在你本地浏览器内完成。'),
      el('p', null, '脚本会记住你的偏好（上次选择的下载线路、悬浮窗位置、是否已阅读本说明），这些只存在浏览器 localStorage 里，随时可清除。'),
      el('p', null, '「自动回复」「批量下载」等功能可能触发站点风控或账号限制，使用前请先确认符合站点规则；由此产生的一切后果由使用者自行承担。'),
      el('p', null, '作者不对脚本的可用性、完整性作任何担保；站点改版、密钥更换、接口调整都可能导致功能失效。'),
      el('p', null, '若你不同意以上任何一条，请点击「暂不使用」并关闭本页。'),
      el('div', { class: 'end' }, '— 已经到底了 —')
    );

    const tip = el('div', { class: 'tip' }, '请向下滑动阅读完整说明');
    const check = el('input', { type: 'checkbox', id: 'dlh-ag-check' });
    check.disabled = true;
    const ok = el('button', null, '请等待 5 秒');
    ok.disabled = true;
    const no = el('button', { class: 'ghost' }, '暂不使用');

    const mask = el('div', { id: 'dlh-mask' },
      el('div', { class: 'card' },
        el('div', { class: 'inner' },
          el('div', { class: 'head' },
            el('div', { class: 'logo' }, avatarEl(42)),
            el('div', null,
              el('h3', null, '免责说明'),
              el('div', { class: 'sub' }, '多站点工具 · 萌玩ACG / 搜书吧 / 尚香书苑')
            )
          ),
          body,
          tip,
          el('label', null, check, el('span', null, '我已阅读并同意上述全部说明')),
          ok,
          no
        )
      )
    );
    shadow.append(mask);

    let scrolled = false;
    let counting = false;

    body.addEventListener('scroll', () => {
      if (scrolled) return;
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 6) {
        scrolled = true;
        check.disabled = false;
        tip.textContent = '✔ 已读完，请勾选同意';
        tip.classList.add('ok');
      }
    });

    check.addEventListener('change', () => {
      if (!check.checked || !scrolled || counting) return;
      counting = true;
      let n = 5;
      ok.textContent = '请等待 ' + n + ' 秒';
      const timer = setInterval(() => {
        n--;
        if (n <= 0) {
          clearInterval(timer);
          ok.textContent = '同意并继续';
          ok.disabled = false;
        } else {
          ok.textContent = '请等待 ' + n + ' 秒';
        }
      }, 1000);
    });

    ok.addEventListener('click', () => {
      try { localStorage.setItem(LS.agreed, '1'); } catch (e) {}
      mask.remove();
      onAgree();
    });

    no.addEventListener('click', () => {
      mask.remove();
      toast('已取消，本次不启用脚本功能');
    });
  }

  /* ==================== 萌玩ACG ==================== */
  const isMPlay = () => /(^|\.)mplay82\.com$/i.test(location.hostname);

  /* 尚香书苑及其镜像域 */
  const isSxsy = () => /(^|\.)(sxsy33\.com|sxyx\.org|sxyx[a-z0-9-]*\.pw|sxsy[a-z0-9-]*\.com)$/i.test(location.hostname);


  /* ==================== 搜书吧（Discuz）站点识别 ==================== */
  let sookHit = false;
  let lastTextScan = 0;

  function isSook() {
    if (sookHit) return true;
    try {
      // 1) 帖子页：有附件链接
      if (document.querySelector("a[href*='attachpay']")) { sookHit = true; return true; }
      // 2) 标题带站名（首页 / 版块页都有）
      if (/搜书吧|soushu/i.test(document.title || '')) { sookHit = true; return true; }
      // 3) 页面里有指向本站的链接 / logo
      if (document.querySelector('a[href*="soushu"], img[alt*="搜书吧"], img[src*="soushu"]')) {
        sookHit = true; return true;
      }
      // 4) 正文里出现站名（每 2 秒最多扫一次，避免频繁 innerText）
      if (Date.now() - lastTextScan > 2000) {
        lastTextScan = Date.now();
        const txt = (document.body && document.body.innerText || '').slice(0, 4000);
        if (/搜书吧|soushu2025/i.test(txt)) { sookHit = true; return true; }
      }
    } catch (e) {}
    return false;
  }

  function getKey() {
    if (keyPromise) return keyPromise;
    keyPromise = (async () => {
      let hex = KEY_FALLBACK;
      try {
        const html = await (await fetch(location.origin + '/', { cache: 'no-store' })).text();
        const m = html.match(/\/assets\/index-[\w.-]+\.js/);
        if (m) {
          const js = await (await fetch(location.origin + m[0], { cache: 'no-store' })).text();
          const k = js.match(/keyHex\s*[:=]\s*["']([0-9a-fA-F]{64})["']/);
          if (k) hex = k[1];
        }
      } catch (e) {}
      const raw = new Uint8Array(hex.match(/../g).map(h => parseInt(h, 16)));
      return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    })();
    return keyPromise;
  }

  async function unseal(text) {
    const o = JSON.parse(String(text).trim());
    const env = o.p ? JSON.parse(td.decode(b64(o.p))) : o;
    const ct = b64(env.data);
    const tag = b64(env.tag);
    const buf = new Uint8Array(ct.length + tag.length);
    buf.set(ct, 0);
    buf.set(tag, ct.length);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64(env.iv), tagLength: 128 }, await getKey(), buf);
    return JSON.parse(td.decode(plain));
  }

  function currentPostId() {
    const u = new URL(location.href);
    const q = u.searchParams.get('id') || u.searchParams.get('postId');
    if (q && /^\d+$/.test(q)) return q;
    const s = u.pathname + u.hash;
    let m = s.match(/(?:post|detail|article|content)s?[/=](\d+)/i);
    if (m) return m[1];
    m = s.match(/(\d{4,})/);
    return m ? m[1] : null;
  }

  const fileUrl = key => 'https://' + DL_HOSTS[hostIndex] + '/' + String(key).replace(/^\/+/, '');

  function renderMPlay(data, id) {
    const links = (data.downloadLinks || []).filter(l => l && (l.objectKey || l.url));
    const body = typeof data.content === 'string' ? data.content : '';

    const listBox = el('div', { class: 'list' });
    const barText = el('div', { class: 'bar' });

    const draw = () => {
      listBox.textContent = '';
      links.forEach(l => {
        const key = l.objectKey || l.url;
        listBox.append(el('a', { class: 'item', href: fileUrl(key), target: '_blank', rel: 'noreferrer' },
          el('span', { class: 'ver' }, l.version || ''),
          el('span', { class: 'name' }, l.name || key.split('/').pop()),
          el('span', { class: 'go' }, '下载')
        ));
      });
      if (!links.length) listBox.append(el('div', { class: 'bar' }, '这篇没有下载文件'));
      barText.textContent = links.length + ' 个文件 · ' + DL_HOSTS[hostIndex] + ' ';
      barText.append(el('button', {
        onclick: () => {
          hostIndex = (hostIndex + 1) % DL_HOSTS.length;
          try { localStorage.setItem(LS.host, hostIndex); } catch (e) {}
          draw();
        }
      }, '切换线路'));
    };
    draw();

    show(el('div', { id: 'dlh-panel' },
      el('div', { class: 'hd' },
        el('div', { class: 'ava' }, avatarEl(30), el('i', { class: 'live' })),
        el('div', { class: 'tt' },
          el('b', null, 'GrabKit'),
          el('small', null, (data.title || ('帖子 ' + id)) + ' · ' + links.length + ' 个文件')
        ),
        el('button', { class: 'x', onclick: closePanel }, '×')
      ),
      barText,
      links.length ? listBox : el('div', { class: 'bar' }, '这篇没有文件'),
      body ? el('details', null,
        el('summary', null, '查看会员正文（' + body.length + ' 字）'),
        el('pre', { text: body })
      ) : null,
      el('div', { class: 'foot' },
        el('button', {
          class: 'main',
          onclick: () => openAll(links.map(l => fileUrl(l.objectKey || l.url)),
            msg => { barText.firstChild.nodeValue = msg + ' '; })
        }, '全部下载'),
        el('button', {
          onclick: () => copy(links.map(l => fileUrl(l.objectKey || l.url)).join('\n'), '已复制 ' + links.length + ' 条链接')
        }, '复制链接')
      )
    ));
  }

  async function runMPlay(id) {
    setBusy(true);
    try {
      const r = await fetchWithRetry(location.origin + '/api/public/posts/' + id + '/content', 1);
      renderMPlay(await unseal(await r.text()), id);
    } catch (e) {
      show(el('div', { id: 'dlh-panel' },
        el('div', { class: 'hd' },
          el('div', { class: 'ava' }, avatarEl(30), el('i', { class: 'live err' })),
          el('div', { class: 'tt' }, el('b', null, 'GrabKit'), el('small', null, '解封失败 · 接口或密钥可能已变更')),
          el('button', { class: 'x', onclick: closePanel }, '×')
        ),
        el('div', { class: 'err' }, String(e && e.message || e) + '\n请确认当前是具体资源详情页；HTTP 401 表示站点已更换加密密钥。')
      ));
    } finally {
      setBusy(false);
    }
  }

  /* ==================== 搜书吧 / Discuz ==================== */
  function toAttachment(href) {
    const ids = String(href).match(/\d{3,}/g);
    if (!ids || ids.length < 2) return null;
    return '?mod=attachment&aid=' + btoa([ids[0], '1', '1', '1', ids[1]].join('|'));
  }

  function attachList() {
    const seen = new Set();
    const out = [];
    document.querySelectorAll("a[href*='attachpay']").forEach((a, i) => {
      const rel = toAttachment(a.getAttribute('href') || a.href);
      if (!rel) return;
      let abs;
      try { abs = new URL(rel, location.href).href; } catch (e) { return; }
      if (seen.has(abs)) return;
      seen.add(abs);
      out.push({ href: abs, title: (a.textContent || '').trim() || ('附件 ' + (i + 1)) });
    });
    return out;
  }

  function renderDiscuz() {
    const items = attachList();
    const bar = el('div', { class: 'bar' }, items.length + ' 个附件 · 已转直链');
    const listBox = el('div', { class: 'list' });

    items.forEach(it => {
      listBox.append(el('a', { class: 'item', href: it.href, target: '_blank', rel: 'noreferrer' },
        el('span', { class: 'name' }, it.title),
        el('span', { class: 'go' }, '下载')
      ));
    });
    if (!items.length) listBox.append(el('div', { class: 'bar' }, '这个页面没找到附件'));

    const replyOn = () => localStorage.getItem(LS.reply) === '1';
    const replyBtn = el('button', {
      onclick: () => {
        const on = !replyOn();
        try { localStorage.setItem(LS.reply, on ? '1' : '0'); } catch (e) {}
        replyBtn.textContent = '自动回复：' + (on ? '开' : '关');
        toast(on ? '已开启：进帖子自动回一句' : '已关闭自动回复');
      }
    }, '自动回复：' + (replyOn() ? '开' : '关'));

    show(el('div', { id: 'dlh-panel' },
      el('div', { class: 'hd' },
        el('div', { class: 'ava' }, avatarEl(30), el('i', { class: 'live' })),
        el('div', { class: 'tt' },
          el('b', null, 'GrabKit'),
          el('small', null, '搜书吧 · ' + items.length + ' 个附件 · ' + (document.title.slice(0, 18) || 'Discuz'))
        ),
        el('button', { class: 'x', onclick: closePanel }, '×')
      ),
      bar,
      items.length ? listBox : el('div', { class: 'bar' }, '这个页面没找到附件'),
      el('div', { class: 'foot' },
        el('button', {
          class: 'main',
          onclick: () => openAll(items.map(i => i.href), msg => { bar.textContent = msg; })
        }, '全部下载'),
        el('button', {
          onclick: () => copy(items.map(i => i.href).join('\n'), '已复制 ' + items.length + ' 条直链')
        }, '复制链接'),
        replyBtn
      )
    ));
  }

  function autoReply() {
    if (localStorage.getItem(LS.reply) !== '1') return;
    if (sessionStorage.getItem(SS_REPLIED)) return;
    const ta = document.querySelector('#fastpostmessage') || document.querySelector("textarea[name='message']");
    const sub = document.querySelector('#fastpostsubmit') || document.querySelector("button[type='submit']");
    if (!ta || !sub) return;
    ta.value = REPLY_TEXT;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => {
      try { sub.click(); sessionStorage.setItem(SS_REPLIED, '1'); } catch (e) {}
    }, 1200);
  }

  /* ==================== 功能菜单 ==================== */
  let menu = null;
  let docDownHandler = null;

  function closeMenu() {
    if (docDownHandler) {
      document.removeEventListener('mousedown', docDownHandler, true);
      docDownHandler = null;
    }
    if (menu) { menu.remove(); menu = null; }
  }

  function doSook() {
    if (document.querySelector("a[href*='attachpay']")) {
      mode = 'sook';
      renderDiscuz();
    } else {
      toast('当前页没有附件：点进任意小说帖子后再点我');
    }
  }

  function doMplay() {
    if (isMPlay()) {
      const id = currentPostId();
      if (!id) { toast('这个页面没识别到帖子 ID，请打开具体资源页'); return; }
      runMPlay(id);
    } else {
      window.open('https://www.mplay82.com/', '_blank', 'noopener');
      toast('已在新标签打开萌玩ACG');
    }
  }

  function showMenu() {
    ensureUI();
    if (menu) { closeMenu(); return; }

    const sookOk = !!document.querySelector("a[href*='attachpay']");
    const mpOk = isMPlay();
    const cnt = document.querySelectorAll("a[href*='attachpay']").length;

    const m = el('div', { id: 'dlh-menu' },
      el('div', { class: 'mh' },
        el('div', { class: 'mini' }, avatarEl(34)),
        el('div', { class: 'nm' },
          el('b', null, 'GrabKit'),
          el('small', null, '选择要用的功能')
        )
      ),
      el('div', {
        class: 'item' + (sookOk ? '' : ' dis'),
        onclick: () => { closeMenu(); doSook(); }
      },
        el('div', { class: 'ico' }, '📖'),
        el('div', { class: 'tx' },
          el('b', null, '搜书吧'),
          el('small', null, sookOk ? ('当前页 ' + cnt + ' 个附件 · 一键转直链') : '当前是列表页 · 点进帖子再下载')
        ),
        el('div', { class: 'arw' }, '›')
      ),
      el('div', {
        class: 'item' + (mpOk ? '' : ' dis'),
        onclick: () => { closeMenu(); doMplay(); }
      },
        el('div', { class: 'ico' }, '🎬'),
        el('div', { class: 'tx' },
          el('b', null, '萌玩ACG'),
          el('small', null, mpOk ? '当前页可用 · 会员资源直链' : '点击在新标签打开站点')
        ),
        el('div', { class: 'arw' }, '›')
      ),
      el('div', {
        class: 'item' + (isSxsy() ? '' : ' dis'),
        onclick: () => { closeMenu(); initCoinModule(); }
      },
        el('div', { class: 'ico' }, '🏮'),
        el('div', { class: 'tx' },
          el('b', null, '尚香书院'),
          el('small', null, isSxsy() ? '签到 + 推广注册 · 每天约 70 金币' : '仅在尚香书院可用')
        ),
        el('div', { class: 'arw' }, '›')
      )
    );

    shadow.append(m);
    menu = m;

    // 紧贴头像按钮弹出：优先上方，空间不足则下方
    const btn = $('#dlh-btn');
    if (btn) {
      const r = btn.getBoundingClientRect();
      const W = m.offsetWidth || 274;
      const H = m.offsetHeight || 190;
      const left = Math.min(Math.max(8, r.right - W), window.innerWidth - W - 8);
      let top = r.top - H - 12;
      if (top < 8) top = Math.min(r.bottom + 12, window.innerHeight - H - 8);
      m.style.left = left + 'px';
      m.style.top = top + 'px';
    }

    docDownHandler = e => {
      const path = (e.composedPath && e.composedPath()) || [];
      if (path.indexOf(m) >= 0 || (btn && path.indexOf(btn) >= 0)) return;
      closeMenu();
    };
    setTimeout(() => { if (menu) document.addEventListener('mousedown', docDownHandler, true); }, 0);
  }

  /* ==================== 入口 ==================== */
  function mount(kind) {
    if ($('#dlh-btn')) return true;
    mode = kind;
    ensureUI();

    const btn = el('button', {
      id: 'dlh-btn',
      title: 'GrabKit · ' + AUTHOR.name,
      onclick: () => {
        if (btn.dataset.dragged) return;
        showMenu();
      }
    },
      el('span', { class: 'spin-ring' }),
      el('span', { class: 'av-wrap' }, avatarEl(60))
    );
    shadow.append(btn);
    dragify(btn, btn, LS.posBtn);
    requestAnimationFrame(() => restorePos(btn, LS.posBtn));
    return true;
  }

  function detect() {
    if ($('#dlh-btn')) return true;
    if (isSxsy()) return mount('sxsy');
    if (isMPlay()) return mount('mplay');
    if (isSook()) return mount('sook');
    return false;
  }

  let observer = null;
  let queued = false;

  function stopWatch() { if (observer) { observer.disconnect(); observer = null; } }

  function scheduleDetect() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (detect() && !isMPlay()) stopWatch();
    }, 350);
  }

  function hasTarget() {
    return isMPlay() || isSook() || isSxsy();
  }

  function afterSplash() {
    const hit = detect();
    if (hit && mode === 'sook') {
      setTimeout(autoReply, 1200);
      setTimeout(autoReply, 3200);
    }
    observer = new MutationObserver(scheduleDetect);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    // 萌玩是 SPA 需要长期观察；搜书吧这类服务端渲染站 15 秒后收手
    if (!isMPlay()) setTimeout(stopWatch, 15000);
  }

  /* ==================== 强制更新检查 ==================== */
  const UPDATE = {
    /* 多源：按顺序尝试，第一个拿到就用。GitHub 国内不稳，jsDelivr 优先，自建站兜底 */
    /* @latest 解析到最新 tag，不像 @main 那样被 CDN 缓存卡住 */
    uris: [
      'https://cdn.jsdelivr.net/gh/2068162897/grabkit@latest/version.json',
      'https://2068162897.github.io/grabkit/version.json',
      'https://cdn.jsdelivr.net/gh/2068162897/grabkit@main/version.json',
      'https://sxsy33.com/dl/grabkit-version.json'
    ],
    page: 'https://2068162897.github.io/grabkit/',
    file: 'https://cdn.jsdelivr.net/gh/2068162897/grabkit@latest/GrabKit.user.js',
    ver: '5.4.3',
    key: 'gk_update_defer'
  };

  function cmpVer(a, b) {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  async function checkUpdate() {
    let def = '';
    try { def = sessionStorage.getItem(UPDATE.key) || ''; } catch (e) {}
    if (def === UPDATE.ver) return;                 // 本会话已选择暂缓

    /* 所有源都查，取版本最高的那个 —— 免疫单个 CDN 的缓存滞后 */
    let info = null;
    await Promise.all(UPDATE.uris.map(async u => {
      try {
        const r = await fetch(u + (u.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const raw = await r.text();
        const j = JSON.parse(raw.replace(/^[﻿​s]+/, ''));   // 去 BOM
        if (!j || !j.v) return;
        if (!info || cmpVer(j.v, info.v) > 0) info = j;
      } catch (e) {}
    }));
    if (!info || !info.v) return;                   // 全部失败就放行，绝不卡死用户
    if (cmpVer(info.v, UPDATE.ver) <= 0) return;     // 已是最新
    forceUpdateModal(info);
  }

  function forceUpdateModal(info) {
    ensureUI();
    if ($('#dlh-force')) return;

    const go = el('button', { style: 'width:100%;margin-top:6px' }, '立即更新');
    go.onclick = () => { location.href = (info.url || UPDATE.file); };

    const later = el('button', { class: 'ghost', style: 'width:100%;margin-top:8px' }, '继续用旧版');
    later.onclick = () => {
      try { sessionStorage.setItem(UPDATE.key, UPDATE.ver); } catch (e) {}
      mask.remove();
    };

    const mask = el('div', {
      id: 'dlh-force',
      style: 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
             'background:rgba(5,8,15,.86);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)'
    },
      el('div', {
        style: 'width:330px;max-width:92vw;padding:26px 22px;border-radius:20px;' +
               'background:linear-gradient(165deg,#151b2c,#0a0e18);border:1px solid rgba(255,255,255,.12);' +
               'box-shadow:0 30px 80px -20px #000;color:#e7eefb;' +
               'font:13px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;text-align:center'
      },
        el('div', { style: 'font-size:34px;line-height:1;margin-bottom:12px' }, '🚀'),
        el('div', { style: 'font-size:16px;font-weight:700;margin-bottom:6px' }, '发现新版本'),
        el('div', { style: 'font-size:12px;color:#8b99b4;margin-bottom:16px' },
          '当前 v' + UPDATE.ver + '  →  最新 v' + info.v),
        el('div', {
          style: 'font-size:12px;color:#c3cbe0;margin-bottom:18px;text-align:left;white-space:pre-wrap;' +
                 'padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.045);' +
                 'border:1px solid rgba(255,255,255,.08)'
        }, info.note || '功能与兼容性有更新，建议立即升级。'),
        go,
        later,
        el('div', { style: 'margin-top:12px;font-size:10.5px;color:#5f6b85' }, '继续用旧版只在本标签页有效')
      )
    );
    shadow.append(mask);
  }

  function boot() {
    ensureUI();
    if (!hasTarget()) { afterSplash(); return; }
    checkUpdate();
    let agreed = false;
    try { agreed = localStorage.getItem(LS.agreed) === '1'; } catch (e) {}
    const go = () => showSplash(afterSplash);
    if (agreed) go();
    else showAgreement(go);       // 先免责声明，同意后再播启动动画
  }

  document.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      const b = $('#dlh-btn');
      if (b) b.click();
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  /* ==================== 尚香书苑 · 金币助手（合并模块） ==================== */
  function initCoinModule() {
    const exist = document.querySelector('.ck');
    if (exist) { exist.style.display = exist.style.display === 'none' ? '' : 'none'; return; }
/* ==================== 配置 ==================== */
  const CFG = {
    DAILY_CAP: 8,                  // 每日注册上限
    SIGNIN_AJAX: '/plugin.php?id=sx_signin:ajax',
    SIGNIN_CAP: '/plugin.php?id=sx_signin:captcha',
    STORE: 'sxsy_coin_v2',
    EMAIL_KEY: 'sxsy_email_base',
    UID_KEY: 'sxsy_main_uid',      // 主号 uid，每个使用者各自保存
  };

  /* ==================== 状态 ==================== */
  const $ = (s, r) => (r || document).querySelector(s);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const today = new Date().toISOString().slice(0, 10);
  const S = JSON.parse(localStorage.getItem(CFG.STORE) || '{}');
  if (S.day !== today) { S.day = today; S.signin = false; S.reg = 0; }
  let busy = false;
  let waiters = {};

  const save = () => localStorage.setItem(CFG.STORE, JSON.stringify(S));
  const formhash = () => (document.querySelector('input[name="formhash"]') || {}).value || '';

  /* ==================== 样式 ==================== */
  const CSS = `
  .ck{position:fixed;right:18px;bottom:18px;width:290px;z-index:2147483000;
    font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
    color:#e7eefb;border-radius:16px;overflow:hidden;
    background:linear-gradient(165deg,rgba(16,21,35,.975),rgba(9,13,22,.99));
    border:1px solid rgba(255,255,255,.10);
    box-shadow:0 26px 70px -22px rgba(0,0,0,.95),0 0 0 1px rgba(255,255,255,.03) inset;
    backdrop-filter:blur(22px) saturate(160%);-webkit-backdrop-filter:blur(22px) saturate(160%)}
  .ck-hd{display:flex;align-items:center;gap:8px;padding:10px 12px;cursor:move;user-select:none;
    background:linear-gradient(180deg,rgba(255,255,255,.055),transparent);
    border-bottom:1px solid rgba(255,255,255,.07)}
  .ck-hd .d{width:7px;height:7px;border-radius:50%;background:#3ddc97;box-shadow:0 0 9px #3ddc97;flex:0 0 auto}
  .ck-hd .d.busy{background:#ffc857;box-shadow:0 0 9px #ffc857;animation:bl 1.1s infinite}
  @keyframes bl{50%{opacity:.35}}
  .ck-hd .t{flex:1;font-weight:650;font-size:12.5px}
  .ck-hd .x{width:20px;height:20px;border:0;border-radius:6px;background:rgba(255,255,255,.07);
    color:#9aa6bd;cursor:pointer;font-size:13px;line-height:1;display:grid;place-items:center}
  .ck-hd .x:hover{background:rgba(255,255,255,.15);color:#fff}
  .ck-bd{padding:11px 12px 12px;max-height:min(76vh,640px);overflow:auto}
  .ck-stat{display:flex;gap:6px;margin-bottom:10px}
  .ck-stat div{flex:1;text-align:center;padding:6px 3px;border-radius:9px;
    background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08)}
  .ck-stat b{display:block;font-size:14.5px;font-weight:680;color:#c8deff;line-height:1.2}
  .ck-stat span{font-size:10px;color:#8b99b4}
  .ck-sec{border:1px solid rgba(255,255,255,.08);border-radius:11px;margin-bottom:9px;
    background:rgba(255,255,255,.022);overflow:hidden}
  .ck-sh{display:flex;align-items:center;gap:6px;padding:8px 10px;cursor:pointer;font-size:12px;font-weight:600}
  .ck-sh .n{flex:1}
  .ck-sh .s{font-size:10.5px;font-weight:400;color:#8b99b4}
  .ck-sc{display:none;padding:0 10px 10px}
  .ck-sec.open .ck-sc{display:block}
  .ck-btn{width:100%;border:0;border-radius:9px;padding:8px;font-size:12.5px;font-weight:650;cursor:pointer;
    background:linear-gradient(135deg,#7c83ff,#22d3ee);color:#0a0e17;transition:.18s;margin-top:6px;
    box-shadow:0 10px 24px -12px rgba(124,131,255,.95)}
  .ck-btn:hover:not(:disabled){transform:translateY(-1px)}
  .ck-btn:disabled{opacity:.42;cursor:not-allowed;transform:none;box-shadow:none}
  .ck-btn.g{background:rgba(255,255,255,.06);color:#c2cbe0;border:1px solid rgba(255,255,255,.10);box-shadow:none}
  .ck-btn.g:hover:not(:disabled){background:rgba(255,255,255,.12);color:#fff}
  .ck-row{display:flex;gap:6px}
  .ck-row>*{flex:1}
  .ck-in{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;font-size:12.5px;
    background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.12);color:#e7eefb;outline:none;transition:.16s}
  .ck-in:focus{border-color:rgba(124,131,255,.6);background:rgba(124,131,255,.09)}
  .ck-in.code{letter-spacing:2px;text-align:center;text-transform:uppercase;font-size:14px}
  .ck-in.code2{letter-spacing:1px;text-align:center;font-size:14px;font-family:ui-monospace,Consolas,monospace}
  .ck-cap{display:flex;gap:6px;align-items:center;margin-top:6px}
  .ck-cap img{height:32px;width:96px;border-radius:6px;cursor:pointer;background:#fff;flex:0 0 auto;
    border:1px solid rgba(255,255,255,.14)}
  .ck-cap .ck-in{flex:1}
  .ck-hide{display:none !important}
  .ck-link{display:block;margin-top:5px;font-size:11px;color:#7fa8ff;text-decoration:none;
    padding:4px 0;transition:.15s;cursor:pointer}
  .ck-link:hover{color:#a9c4ff;text-decoration:underline}
  .ck-tip{font-size:10.5px;color:#7c8aa5;margin-top:5px;line-height:1.5}
  .ck-log{margin-top:8px;max-height:260px;overflow:auto;padding:8px;border-radius:9px;
    background:rgba(0,0,0,.34);border:1px solid rgba(255,255,255,.07);
    font:11px/1.6 ui-monospace,Consolas,monospace;color:#93a2bd;white-space:pre-wrap;word-break:break-all}
  .ck-log .ok{color:#3ddc97}.ck-log .er{color:#ff8a8a}.ck-log .wa{color:#ffc857}.ck-log .hi{color:#8fb6ff}
  .ck-toast{position:fixed;left:50%;top:22px;transform:translate(-50%,-18px);z-index:2147483001;
    padding:11px 20px;border-radius:12px;font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
    color:#eafff5;background:rgba(20,60,45,.96);border:1px solid rgba(61,220,151,.5);
    box-shadow:0 20px 50px -18px rgba(0,0,0,.9);opacity:0;pointer-events:none;transition:.25s}
  .ck-toast.on{opacity:1;transform:translate(-50%,0)}
  .ck-toast.er{color:#ffeaea;background:rgba(66,24,24,.96);border-color:rgba(255,110,110,.5)}
  `;
  const s0 = document.createElement('style'); s0.textContent = CSS; document.head.appendChild(s0);

  /* ==================== 结构 ==================== */
  const P = document.createElement('div');
  P.className = 'ck';
  P.innerHTML = `
  <div class="ck-hd">
    <span class="d" data-e="dot"></span>
    <span class="t">金币助手 <b style="font-weight:400;font-size:10px;color:#7c8aa5" data-e="ver">v3.1.0</b></span>
    <button class="x" data-e="min">−</button>
  </div>
  <div class="ck-bd">
    <div class="ck-stat">
      <div><b data-e="money">?</b><span>金钱</span></div>
      <div><b data-e="reg">0</b><span>今日注册</span></div>
      <div><b data-e="est">0</b><span>今日预计</span></div>
    </div>

    <div class="ck-sec open" data-sec="signin">
      <div class="ck-sh" data-tog="signin"><span class="n">每日签到</span><span class="s" data-e="sinstate">待签到</span></div>
      <div class="ck-sc">
        <div class="ck-cap">
          <img data-e="cap" alt="验证码" title="点击换一张">
          <input class="ck-in code" data-e="capin" maxlength="4" placeholder="4 位" autocomplete="off">
        </div>
        <button class="ck-btn" data-e="signin">签到领金币</button>
      </div>
    </div>

    <div class="ck-sec" data-sec="reg">
      <div class="ck-sh" data-tog="reg"><span class="n">推广注册</span><span class="s">+8 金钱/次</span></div>
      <div class="ck-sc">
        <input class="ck-in" data-e="uid" placeholder="主号 uid（登录后自动填入）" style="margin-bottom:6px">
        <input class="ck-in" data-e="email" placeholder="你的邮箱（如 you@gmail.com）">
        <a class="ck-link" data-e="tmpmail" href="https://www.temptom.com/zh/" target="_blank" rel="noopener">
          🔗 没有邮箱？用临时邮箱 ↗
        </a>
        <label class="ck-sw" style="margin-top:6px;display:flex;align-items:center;gap:6px;font-size:11.5px;color:#9aa6bd;cursor:pointer">
          <input type="checkbox" data-e="notag" style="accent-color:#7c83ff;width:13px;height:13px">
          <span>直接用这个地址，不加 + 后缀</span>
        </label>
        <div class="ck-row">
          <button class="ck-btn" data-e="one">开始一轮</button>
          <button class="ck-btn g" data-e="logout">退出登录</button>
        </div>
        <div class="ck-cap ck-hide" data-e="regcap">
          <img data-e="regimg" alt="验证码" title="点击换一张">
          <input class="ck-in code" data-e="regin" maxlength="4" placeholder="4 位" autocomplete="off">
        </div>
        <input class="ck-in code2 ck-hide" data-e="mailin" maxlength="12" placeholder="邮件里的验证码（照抄，区分大小写）" style="margin-top:6px">
        <button class="ck-btn g ck-hide" data-e="paste" style="margin-top:6px">📋 从剪贴板填入（推荐，避免认错字母）</button>
        <div class="ck-tip">必须是游客态（自我推广不计）。注册成功会自动登录新号，点「退出登录」再来一轮。</div>
      </div>
    </div>

    <div class="ck-log" data-e="log"></div>
  </div>`;
  document.body.appendChild(P);

  const T = document.createElement('div');
  T.className = 'ck-toast';
  document.body.appendChild(T);

  const E = n => P.querySelector(`[data-e="${n}"]`);
  const logEl = E('log');

  function log(m, c) {
    logEl.innerHTML += `<div class="${c || ''}">[${new Date().toTimeString().slice(0, 8)}] ${m}</div>`;
    logEl.scrollTop = logEl.scrollHeight;
  }
  function dot(m) { E('dot').className = 'd' + (m ? ' ' + m : ''); }
  function toast(t, er) {
    T.textContent = t; T.className = 'ck-toast on' + (er ? ' er' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => T.classList.remove('on'), 3400);
  }
  function paint() {
    E('reg').textContent = (S.reg || 0) + '/' + CFG.DAILY_CAP;
    const est = (S.gainEst != null) ? S.gainEst : (S.reg || 0) * 8;
    E('est').textContent = est ? '+' + est : '0';
    E('sinstate').textContent = S.signin ? '今日已签' : '待签到';
    if (S.signin) { E('signin').disabled = true; E('signin').textContent = '今日已签到'; }
    if ((S.reg || 0) >= CFG.DAILY_CAP) { E('one').disabled = true; E('one').textContent = '今日已达上限'; }
  }
  paint();

  /* 折叠 + 拖动 */
  E('min').onclick = () => P.style.display = P.style.display === 'none' ? '' : 'none';
  P.querySelectorAll('[data-tog]').forEach(h => {
    h.onclick = () => h.parentElement.classList.toggle('open');
  });
  (function () {
    let dx = 0, dy = 0, on = false;
    const hd = P.querySelector('.ck-hd');
    hd.addEventListener('mousedown', e => {
      if (e.target.tagName === 'BUTTON') return;
      on = true; dx = e.clientX - P.offsetLeft; dy = e.clientY - P.offsetTop;
      P.style.right = 'auto'; P.style.bottom = 'auto';
    });
    document.addEventListener('mousemove', e => {
      if (!on) return;
      P.style.left = Math.max(0, Math.min(innerWidth - P.offsetWidth, e.clientX - dx)) + 'px';
      P.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - dy)) + 'px';
    });
    document.addEventListener('mouseup', () => { on = false; });
  })();

  /* ==================== 公共 ==================== */
  async function getMoney() {
    try {
      const r = await fetch('/home.php?mod=spacecp&ac=credit', { credentials: 'same-origin' });
      if (r.status !== 200) return null;
      const t = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
      const m = t.match(/金钱\s*[:：]\s*([\d,]+)/);
      return m ? parseInt(m[1].replace(/,/g, ''), 10) : null;
    } catch (e) { return null; }
  }
  async function refreshMoney() {
    const m = await getMoney();
    if (m != null) E('money').textContent = m;
    return m;
  }
  function isLoggedIn() {
    if (document.querySelector('.vwmy')) return true;
    if (document.querySelector('#um a[href*="action=logout"]')) return true;
    const um = document.getElementById('um');
    if (um && /退出/.test(um.textContent || '')) return true;
    return false;
  }
  function currentUser() {
    const el = document.querySelector('.vwmy');
    return el ? (el.textContent || '').trim() : '';
  }

  /* 当前登录用户的 uid —— 每个使用者各自不同 */
  function detectUid() {
    const sels = ['.vwmy a[href*="uid="]', '#um a[href*="space-uid="]', '#um a[href*="uid="]',
                  'a[href*="mod=space&uid="]', 'a[href*="space-uid="]'];
    for (const s of sels) {
      const a = document.querySelector(s);
      if (!a) continue;
      const m = (a.getAttribute('href') || '').match(/uid=(\d+)/);
      if (m && m[1] !== '0') return m[1];
    }
    const m2 = document.documentElement.innerHTML.match(/discuz_uid\s*=\s*['"](\d+)['"]/);
    if (m2 && m2[1] !== '0') return m2[1];
    return null;
  }
  function getMainUid() {
    const v = (E('uid').value || '').trim() || localStorage.getItem(CFG.UID_KEY) || '';
    return /^\d+$/.test(v) ? v : '';
  }
  function setMainUid(v) {
    if (!/^\d+$/.test(v || '')) return;
    E('uid').value = v;
    localStorage.setItem(CFG.UID_KEY, v);
  }
  function waitFor(kind) { return new Promise(res => { waiters[kind] = res; }); }
  function resolveWait(kind, v) {
    if (waiters[kind]) { const r = waiters[kind]; delete waiters[kind]; r(v); }
  }

  /* {a:1, b:[2,3]} → a=1&b=2&b=3  （URLSearchParams 会把数组压成 "2,3"）*/
  function toBody(obj) {
    const usp = new URLSearchParams();
    Object.keys(obj).forEach(k => {
      const v = obj[k];
      if (Array.isArray(v)) v.forEach(x => usp.append(k, x));
      else if (v !== undefined && v !== null) usp.append(k, v);
    });
    return usp.toString();
  }

  /* ==================== 签到 ==================== */
  function refreshCap() { E('cap').src = CFG.SIGNIN_CAP + '&t=' + Date.now(); E('capin').value = ''; }
  E('cap').onclick = refreshCap;

  E('signin').onclick = async () => {
    if (busy) return;
    const code = (E('capin').value || '').trim().toUpperCase();
    if (code.length < 4) { log('先填 4 位验证码', 'wa'); E('capin').focus(); return; }
    const fh = formhash();
    if (!fh) { log('拿不到 formhash，刷新页面', 'er'); return; }
    busy = true; E('signin').disabled = true; dot('busy');
    try {
      const body = new URLSearchParams({ op: 'signin', formhash: fh, seccode: code }).toString();
      const r = await fetch(CFG.SIGNIN_AJAX, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body,
      });
      const txt = await r.text();
      let j = {}; try { j = JSON.parse(txt); } catch (e) { j = { msg: txt.slice(0, 60) }; }
      const mm = j.msg || '';
      if (j.code === 0 || j.success === true || /签到成功/.test(mm)) {
        const line = '签到成功' + (j.credit != null ? ` +${j.credit} 金钱` : '') + (j.streak != null ? ` · 连续 ${j.streak} 天` : '');
        log(line, 'ok'); toast(line);
        S.signin = true; save();
        if (j.credit) await refreshMoney();
      } else if (/已经签到|已签到/.test(mm)) {
        log('今天已经签过了', 'ok'); S.signin = true; save();
      } else {
        log('签到失败：' + (mm || '未知'), 'er'); refreshCap(); E('capin').focus();
      }
    } catch (e) { log('网络错误 ' + e.message, 'er'); }
    finally { busy = false; dot(''); paint(); if (!S.signin) E('signin').disabled = false; }
  };
  E('capin').addEventListener('keydown', e => { if (e.key === 'Enter') E('signin').click(); });

  /* ==================== 答题 ==================== */
  const QUIZ_RULES = [
    [['水贴', '灌水', '水帖'], '不可以'],
    [['少妇'], '白洁'],
    [['少年'], '阿宾'],
    [['邮箱后缀'], '全选'],
    [['分享资源前'], '全选'],
    [['没收到', '激活邮件', '收不到'], '全选'],
    [['乱码', '广告', '改名'], '全选'],
  ];

  function parseQuiz(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const fh = (doc.querySelector('input[name="formhash"]') || {}).value || '';
    const tok = (doc.querySelector('input[name="qareg_token"]') || {}).value || '';
    const body = { formhash: fh, qareg_token: tok, qaregsubmit: 'true' };
    const notes = [];
    const heads = [...doc.querySelectorAll('h4')].filter(h => /题目\s*\d+\s*[:：]/.test(h.textContent));

    heads.forEach((h, i) => {
      const text = h.textContent, opts = [];
      let nd = h.nextElementSibling;
      const stop = heads[i + 1] || null;
      let guard = 0;
      while (nd && nd !== stop && guard++ < 60) {
        if (nd.tagName === 'INPUT' && nd.name && nd.name.indexOf('question') === 0) {
          let lt = '';
          const lab = nd.id ? doc.querySelector(`label[for="${nd.id}"]`) : null;
          if (lab) lt = lab.textContent.trim();
          if (!lt && nd.nextElementSibling && nd.nextElementSibling.tagName === 'LABEL') {
            lt = nd.nextElementSibling.textContent.trim();
          }
          opts.push({ name: nd.name, value: nd.value, label: lt });
        }
        nd = nd.nextElementSibling;
      }
      if (!opts.length) { notes.push({ q: text.trim().slice(0, 34), r: '没找到选项' }); return; }

      let picked = null;
      const all = () => {
        const by = {};
        opts.forEach(o => (by[o.name] = by[o.name] || []).push(o.value));
        Object.keys(by).forEach(k => { body[k] = by[k]; });
        picked = '全选';
      };

      const hint = text.match(/[【\[]\s*([^】\]]{1,14})\s*[】\]]/);
      if (hint && hint[1].trim() === '全选') all();
      else if (/全选/.test(text)) all();
      else if (hint) {
        const o = opts.find(x => x.label === hint[1].trim());
        if (o) { body[o.name] = o.value; picked = hint[1].trim(); }
      }
      if (!picked) {
        for (const [keys, ans] of QUIZ_RULES) {
          if (!keys.some(k => text.includes(k))) continue;
          if (ans === '全选') { all(); break; }
          const o = opts.find(x => x.label === ans);
          if (o) { body[o.name] = o.value; picked = ans; break; }
        }
      }
      notes.push({
        q: text.replace(/题目\s*\d+\s*[:：]\s*/, '').trim().slice(0, 34),
        r: picked || '✗ 没答出来',
      });
    });
    return { body, fh, tok, notes };
  }

  /* ==================== 推广注册 ==================== */
  (function initEmail() {
    const saved = localStorage.getItem(CFG.EMAIL_KEY);
    if (saved) E('email').value = saved;
    E('notag').checked = localStorage.getItem('sxsy_notag') === '1';
    E('email').addEventListener('change', () => {
      const v = (E('email').value || '').trim();
      if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) {
        localStorage.setItem(CFG.EMAIL_KEY, v);
        toast('邮箱已保存');
      }
    });
    E('notag').addEventListener('change', () => {
      localStorage.setItem('sxsy_notag', E('notag').checked ? '1' : '0');
      toast(E('notag').checked ? '将原样使用地址（只能用一次）' : '将自动加 + 后缀');
    });
    /* 临时邮箱入口 */
    E('tmpmail').addEventListener('click', () => {
      log('已打开 TempTom 临时邮箱（新标签页）', 'hi');
      log('  ① 页面顶部的地址就是你的临时邮箱，点「复制」', '');
      log('  ② 粘进上面的输入框', '');
      log('  ③ 勾上「直接用这个地址，不加 + 后缀」', '');
      log('  ④ 回到这里点「开始一轮」，发码后去那个页面收信', '');
    });
  })();

  async function showRegCap(sh) {
    const r = await fetch(`/misc.php?mod=seccode&update=${Date.now()}&idhash=${sh}`, { credentials: 'same-origin' });
    const blob = await r.blob();
    const img = E('regimg');
    if (img.dataset.u) URL.revokeObjectURL(img.dataset.u);
    img.dataset.u = URL.createObjectURL(blob);
    img.src = img.dataset.u;
    E('regin').value = '';
    E('regcap').classList.remove('ck-hide');
    E('regin').focus();
  }

  E('regimg').onclick = () => {
    const m = document.documentElement.innerHTML.match(/updateseccode\('([^']+)'/);
    showRegCap(m ? m[1] : 'cS');
  };
  E('regin').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = (E('regin').value || '').trim().toUpperCase();
      if (v.length >= 4) resolveWait('captcha', v);
    }
  });
  E('mailin').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = (E('mailin').value || '').trim();     // 原样，不转大小写
      if (v.length >= 4) resolveWait('email', v);
    }
  });
  E('mailin').addEventListener('input', () => {
    // 把输入框里的真实值回显到日志，避免被样式误导
    const v = E('mailin').value || '';
    E('mailin').title = '实际提交：' + v;
  });

  /* 从剪贴板读验证码，避免手打认错字母（U/J、0/O、1/l 等） */
  E('paste').onclick = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const m = (txt || '').match(/[A-Za-z0-9]{4,12}/);
      if (!m) { log('剪贴板里没找到验证码', 'wa'); return; }
      E('mailin').value = m[0];
      log('已从剪贴板填入：' + m[0], 'ok');
      E('mailin').focus();
    } catch (e) {
      log('读剪贴板失败：' + e.message, 'er');
      log('   → 浏览器可能拦了，点地址栏左侧图标允许剪贴板权限', 'wa');
    }
  };

  /* 从 Discuz 的页面里精确抠出提示文字（而不是页面开头那段 JS 配置） */
  function extractMsg(html) {
    const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

    // ① Discuz 的 showmessage 区块
    let m = html.match(/id="messagetext"[^>]*>([\s\S]{0,400}?)<\/(?:div|p)>/i);
    if (m) { const t = strip(m[1]); if (t) return t; }

    // ② alert_error / alert_info
    m = html.match(/class="alert_(?:error|info|right)"[^>]*>([\s\S]{0,400}?)<\/(?:div|p)>/i);
    if (m) { const t = strip(m[1]); if (t) return t; }

    // ③ JS 里的 showError / showmessage
    m = html.match(/show(?:Error|message)\(\s*['"]([^'"]{2,160})/i);
    if (m) return m[1];

    // ④ 去 script/style 后按关键词找
    const h = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
                    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const t = strip(h);
    const k = t.match(/抱歉[^。！]{0,60}/)
           || t.match(/错误[^。！]{0,50}/)
           || t.match(/非法[^。！]{0,50}/)
           || t.match(/您[^。！]{0,50}/);
    if (k) return k[0];

    // ⑤ 兜底：取正文里最像消息的一段（跳过开头的 JS 残留）
    const body = t.replace(/^.*?charset[=:]\s*['"]?utf-8['"]?.{0,200}/i, '');
    return body.slice(0, 120) || '(页面无提示文字)';
  }

  /* ==================== 点击「开始一轮」 ==================== */
  async function runOne() {
    if (busy) return;
    if ((S.reg || 0) >= CFG.DAILY_CAP) { log('今日已达上限 8 次', 'wa'); return; }
    if (isLoggedIn()) {
      log(`当前登录态（${currentUser() || '已登录'}），推广必须游客`, 'wa');
      log('→ 点「退出登录」，退出后再点「开始一轮」', 'hi');
      toast('请先手动退出登录', true);
      return;
    }
    const base = (E('email').value || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(base)) { log('先填你的邮箱', 'er'); E('email').focus(); return; }

    const mainUid = getMainUid();
    if (!mainUid) {
      log('先填主号 uid —— 登录一次会自动填入，或手动输入数字 uid', 'er');
      E('uid').focus();
      return;
    }
    log('主号 uid ' + mainUid + '，本轮收益记到这个号', 'hi');

    const noTag = E('notag').checked;
    const [u, d] = base.split('@');
    const alias = noTag ? base : `${u}+${String(Date.now()).slice(-6)}@${d}`;

    busy = true; E('one').disabled = true; dot('busy');
    try {
      const m0 = await refreshMoney();
      if (m0 == null) log('主号金钱读不到（游客态读不到积分页，正常）', 'wa');
      else log(`主号金钱 ${m0}`, 'hi');
      log(`本轮收码地址 ${alias}${noTag ? '（原样，不加 + 后缀）' : ''}`, 'hi');
      if (noTag) log('   ⚠ 原样地址只能用一次，第二次会提示「邮箱已被注册」', 'wa');

      const home = await fetch(`/?fromuid=${mainUid}`, { credentials: 'same-origin' });
      log(`① 推广链接 ${home.status}`, home.status === 200 ? 'ok' : 'er');
      if (home.status !== 200) { log('被 WAF 拦了，等十几分钟再试', 'er'); return; }

      const reg = await fetch('/member.php?mod=reg', { credentials: 'same-origin' });
      const regText = await reg.text();
      if (reg.status !== 200) { log(`② 注册页 ${reg.status}`, 'er'); return; }
      const q = parseQuiz(regText);
      if (!q.tok) { log('② 没拿到 token（检查是不是登录态）', 'er'); return; }

      log(`② 解析到 ${q.notes.length} 道题：`, 'hi');
      q.notes.forEach((n, i) => {
        const ok = n.r && n.r !== '✗ 没答出来' && n.r !== '没找到选项';
        log(`   ${i + 1}. ${n.q} → ${n.r}`, ok ? 'ok' : 'er');
      });
      log(`   提交体：${decodeURIComponent(toBody(q.body)).slice(0, 140)}`, 'hi');
      if (q.notes.some(n => !n.r || n.r === '✗ 没答出来' || n.r === '没找到选项')) {
        log('   ✗ 有题答不出来，提交必失败', 'er');
        return;
      }

      const sub = await fetch('/member.php?mod=reg', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: toBody(q.body),
      });
      const subText = await sub.text();
      if (!/seccode|邮箱验证码/.test(subText)) {
        const msg = extractMsg(subText);
        log('② 答题被拒', 'er');
        log('   站点原话：' + msg, 'er');
        if (/正确率|答题/.test(msg)) log('   → 有题答错了，对照上面每题的结果', 'wa');
        else if (/来路|验证字串|非法/.test(msg)) log('   → formhash/token 失效，刷新重试', 'wa');
        else if (/已经登录|已登录/.test(msg)) log('   → 还是登录态，必须先退出', 'wa');
        else if (/题目/.test(msg)) log('   → 页面又出了题目，说明在重答', 'wa');
        return;
      }
      log('② 答题通过', 'ok');

      const sh = (subText.match(/updateseccode\('([^']+)'/) || [, 'cS'])[1];
      const fh = (subText.match(/name="formhash" value="([0-9a-zA-Z]+)"/) || [, q.fh])[1];
      // 服务条款令牌：每次页面加载都不同，必须从表单里取
      const agreeM = subText.match(/name="agreebbrule"[^>]*value="([^"]*)"/)
                  || subText.match(/value="([^"]*)"[^>]*name="agreebbrule"/);
      const agreeVal = agreeM ? agreeM[1] : '';
      if (!agreeVal) log('   ⚠ 没找到 agreebbrule，注册可能因服务条款被拒', 'wa');
      else log(`   服务条款令牌 ${agreeVal}`, 'hi');

      /* ============ 找出注册表单，原样收集所有字段 ============ */
      function collectRegForm(html) {
        const d = new DOMParser().parseFromString(html, 'text/html');
        let form = null;
        for (const f of d.querySelectorAll('form')) {
          if (f.querySelector('input[name="emailreg_code"]')) { form = f; break; }
        }
        if (!form) {
          for (const f of d.querySelectorAll('form')) {
            if (f.querySelector('input[type="password"]') && (f.id || '') !== 'lsform') { form = f; break; }
          }
        }
        if (!form) return null;
        const out = [];
        form.querySelectorAll('input,select,textarea').forEach(el => {
          if (!el.name) return;
          const t = (el.type || el.tagName).toLowerCase();
          if ((t === 'checkbox' || t === 'radio') && !el.checked) return;
          if (t === 'submit' || t === 'button' || t === 'reset') return;
          out.push({ name: el.name, value: el.value || '', type: t });
        });
        return out;
      }

      const regFields = collectRegForm(subText);

      /* Discuz 会把注册字段名随机化（反机器人）：
         usppsP[text]=用户名 gtRZF2[password]=密码 HxF6wd[password]=确认 SjIigi[text]=邮箱
         识别规则：emailreg_code 往前 4 个，按类型分 */
      let UN = 'username', PW = 'password', PW2 = 'password2', EM = 'email';
      if (regFields && regFields.length) {
        const idx = regFields.findIndex(f => f.name === 'emailreg_code');
        const slice = idx >= 4 ? regFields.slice(idx - 4, idx) : [];
        const pws = slice.filter(f => f.type === 'password');
        const txts = slice.filter(f => f.type === 'text');
        if (pws.length >= 2) { PW = pws[0].name; PW2 = pws[1].name; }
        if (txts.length >= 2) { UN = txts[0].name; EM = txts[1].name; }
      }

      if (regFields && regFields.length) {
        log('═══ 注册表单真实字段 ═══', 'hi');
        regFields.forEach(f => log(`   ${f.name} [${f.type}] = ${String(f.value).slice(0, 18)}`, ''));
        log(`   → 用户名=${UN}  密码=${PW}  确认=${PW2}  邮箱=${EM}`, 'ok');
      } else {
        log('⚠ 没找到注册表单，走默认字段', 'wa');
      }

      await showRegCap(sh);
      log('③ 看图上 4 位码，填进面板 →', 'wa');
      const capCode = await waitFor('captcha');
      E('regcap').classList.add('ck-hide');

      const fd = new FormData();
      fd.append('formhash', fh); fd.append('email', alias);
      fd.append('seccodeverify', capCode); fd.append('seccodehash', sh);
      fd.append('seccodemodid', 'member::register');
      const send = await fetch('/plugin.php?id=emailreg:send&inajax=1', {
        method: 'POST', credentials: 'same-origin', body: fd,
      });
      const sendText = await send.text();
      let sj = {}; try { sj = JSON.parse(sendText); } catch (e) { sj = { msg: sendText.slice(0, 60) }; }
      if (sj.code !== 0) {
        const em = sj.msg || '未知错误';
        log('④ 发码失败：' + em, 'er');
        if (/发送次数过多|稍后再试/.test(em)) {
          log('   → 这个会话发过 5 次码了，被计数了', 'wa');
          log('   → 办法① 关掉当前无痕窗口，重新开一个（最快）', 'hi');
          log('   → 办法② 等 20~30 分钟再试', 'wa');
        } else if (/不在允许/.test(em)) {
          log('   → 邮箱域名不在白名单（只认 qq/163/gmail/outlook）', 'wa');
        } else if (/图形验证码/.test(em)) {
          log('   → 图形码填错了，重新点「开始一轮」', 'wa');
        } else if (/已被注册|已存在/.test(em)) {
          log('   → 这个邮箱用过了，勾掉「不加 + 后缀」或换个邮箱', 'wa');
        }
        return;
      }
      log(`④ 已发码到 ${alias}`, 'ok');

      E('mailin').classList.remove('ck-hide'); E('paste').classList.remove('ck-hide');
      log('⑤ 去邮箱看 6 位码，填进面板 →', 'wa');
      log(`   收件人搜：${alias}`, 'hi');
      const dm = (alias.split('@')[1] || '').toLowerCase();
      if (/qq\.com$|163\.com$|126\.com$/.test(dm) && !noTag) {
        log('   ⚠ QQ/163 邮箱通常不支持 + 后缀，这封信可能退信', 'wa');
        log('   ⚠ 若 2 分钟没收到：勾上「不加 + 后缀」重来一次', 'wa');
      } else if (/gmail\.com$/.test(dm)) {
        log('   ⚠ Gmail 容易把这类信扔进垃圾箱，搜 from:fw@sxyx.org', 'wa');
      } else if (/outlook\.com$|hotmail\.com$/.test(dm)) {
        log('   ⚠ Outlook 也检查一下垃圾邮件文件夹', 'wa');
      }
      let mailCode = await waitFor('email');
      E('mailin').classList.add('ck-hide'); E('paste').classList.add('ck-hide');
      log(`⑤ 收到你填的码：${mailCode}（长度 ${mailCode.length}）`, 'hi');

      /* 固定长度随机串（Math.random().toString(36) 长度不固定） */
      const randStr = (n, pool) => {
        const cs = pool || 'abcdefghijklmnopqrstuvwxyz0123456789';
        let s = '';
        for (let i = 0; i < n; i++) s += cs[Math.floor(Math.random() * cs.length)];
        return s;
      };

      /* 看起来像真人的用户名：拼音音节 + 数字，如 linwei4821、zhaoyu2026 */
      const SYL = ['lin', 'chen', 'wang', 'li', 'zhao', 'liu', 'huang', 'zhou', 'wu', 'xu',
        'sun', 'ma', 'zhu', 'hu', 'guo', 'he', 'gao', 'luo', 'zheng', 'liang',
        'xie', 'song', 'tang', 'han', 'feng', 'deng', 'cao', 'peng', 'zeng', 'xiao',
        'tian', 'dong', 'pan', 'yuan', 'cai', 'jiang', 'yu', 'du', 'ye', 'cheng',
        'wei', 'su', 'ding', 'ren', 'shen', 'yao', 'lu', 'jin', 'qiu', 'kong'];
      const pick = a => a[Math.floor(Math.random() * a.length)];
      let user;
      do {
        const style = Math.floor(Math.random() * 3);
        const num = String(Math.floor(Math.random() * 900) + 10);
        if (style === 0) user = pick(SYL) + pick(SYL) + num;          // linwei42
        else if (style === 1) user = pick(SYL) + '_' + pick(SYL) + num; // lin_wei42
        else user = pick(SYL) + num + pick(SYL).slice(0, 2);           // lin42we
      } while (user.length < 6 || user.length > 15);

      const pwd = 'Tt' + randStr(10, 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
      log(`   用户名 ${user}（${user.length} 位）  密码 ${pwd.length} 位`, 'hi');

      /* ⑥ 提交注册：先自动试大小写变体，不行再让你重填 */
      let regOk = false;
      let asked = 0;

      const submitReg = async (code, cap) => {
        /* 以真实表单字段为底，再覆盖运行时值 —— 这样字段名、隐藏项、默认值全对 */
        const body = {};
        if (regFields && regFields.length) {
          regFields.forEach(f => { body[f.name] = f.value; });
        } else {
          body.formhash = fh;
          body.username = user;
          body.password = pwd;
          body.password2 = pwd;
          body.email = alias;
          body.emailreg_code = code;
          body.agreebbrule = agreeVal;
          body.regsubmit = 'yes';
        }
        body.formhash = fh;
        body[UN] = user;
        body[PW] = pwd;
        body[PW2] = pwd;
        body[EM] = alias;
        body.emailreg_code = code;
        body.seccodeverify = cap;
        body.seccodehash = sh;
        body.seccodemodid = 'member::register';
        body.regsubmit = 'yes';

        /* Discuz 的注册处理器常从 $_GET 读字段 → 同时塞进查询串 */
        const qs = new URLSearchParams(body).toString();
        const done = await fetch('/member.php?mod=reg&regsubmit=yes&' + qs, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: qs,
        });
        const text = await done.text();
        /* Discuz 注册成功后跳转页的文案是「您的浏览器没有自动跳转，请点击此链接」
           —— 这是成功，不是失败 */
        const ok = /注册成功|欢迎|正在登录|感谢您的注册|转入登录/.test(text)
                || (/自动跳转|点击此链接/.test(text) && !/抱歉|错误|非法|不得|不能/.test(text));
        return { ok, text };
      };

      // 变体顺序：原样 → 全大写 → 全小写（去重）
      const variants = [...new Set([
        mailCode,
        mailCode.toUpperCase(),
        mailCode.toLowerCase(),
      ])].filter(Boolean);

      for (let vi = 0; vi < variants.length && !regOk; vi++) {
        const code = variants[vi];
        if (vi > 0) log(`   自动试大小写变体：${code}`, 'hi');

        const r = await submitReg(code, capCode);
        if (r.ok) {
          regOk = true;
          S.reg = (S.reg || 0) + 1;
          S.gainEst = (S.gainEst || 0) + 8;
          save(); paint();
          log('════════ 注册成功 ════════', 'ok');
          log(`   用户名：${user}`, 'ok');
          log(`   密码　：${pwd}`, 'ok');
          log(`   本轮 +8 金钱 +5 贡献`, 'ok');
          log(`   今日累计 +${S.gainEst} 金钱（${S.reg}/8 次）`, 'ok');
          log('   请立刻记下账密（这个号已自动登录）', 'wa');
          if (code !== mailCode) log(`   （邮件码用了变体：${mailCode} → ${code}）`, 'wa');
          break;
        }

        const msg = extractMsg(r.text);
        log(`   试 ${code} → ${msg}`, 'wa');

        if (!/验证码/.test(msg)) {
          log('⑥ 注册失败', 'er');
          log('   站点原话：' + msg, 'er');
          if (/邮箱.*(已|被).*注册|邮箱已存在/i.test(msg)) {
            log('   → 这个邮箱用过了，换一个或勾掉「不加 + 后缀」', 'wa');
          } else if (/用户名/.test(msg)) {
            log('   → 用户名撞了，再点一次会换随机名', 'wa');
          } else if (/密码/.test(msg)) {
            log('   → 密码不合规则', 'wa');
          } else if (/权限|禁止|不允许/.test(msg)) {
            log('   → 站点限制了注册（IP 可能被标记）', 'wa');
          }
          return;
        }
      }

      // 变体都不过 → 让用户重填（最多 2 次）
      while (!regOk && asked < 2) {
        asked++;
        log('   → 大小写变体都试过了，重新填一次（看清邮件里的写法）', 'wa');
        E('mailin').classList.remove('ck-hide'); E('paste').classList.remove('ck-hide');
        E('mailin').value = '';
        E('mailin').focus();
        const again = await waitFor('email');
        E('mailin').classList.add('ck-hide'); E('paste').classList.add('ck-hide');
        log(`   收到你填的码：${again}（长度 ${again.length}）`, 'hi');

        const r = await submitReg(again, capCode);
        if (r.ok) {
          regOk = true;
          S.reg = (S.reg || 0) + 1;
          S.gainEst = (S.gainEst || 0) + 8;
          save(); paint();
          log('════════ 注册成功 ════════', 'ok');
          log(`   用户名：${user}`, 'ok');
          log(`   密码　：${pwd}`, 'ok');
          log(`   本轮 +8 金钱 +5 贡献`, 'ok');
          log(`   今日累计 +${S.gainEst} 金钱（${S.reg}/8 次）`, 'ok');
          log('   请立刻记下账密（这个号已自动登录）', 'wa');
          break;
        }
        const msg = extractMsg(r.text);
        log('   ' + (msg || '注册失败'), 'er');
      }

      if (!regOk) return;

      await sleep(2500);
      const m1 = await refreshMoney();
      if (m0 != null && m1 != null) {
        const dd = m1 - m0;
        log(`⑦ 金钱 ${m0} → ${m1} (${dd >= 0 ? '+' : ''}${dd})`, dd >= 8 ? 'ok' : 'wa');
        if (dd >= 8) toast(`+${dd} 金钱  今日 ${S.reg}/8`);
        else toast('没涨 8？可能同 IP 去重，换个网络再试', true);
      }
    } catch (e) { log('异常：' + e.message, 'er'); }
    finally { busy = false; dot(''); if ((S.reg || 0) < CFG.DAILY_CAP) { E('one').disabled = false; } paint(); }
  };

  E('one').onclick = runOne;

  E('logout').onclick = () => {
    const fh = formhash();
    location.href = fh
      ? `/member.php?mod=logging&action=logout&formhash=${fh}`
      : '/member.php?mod=logging&action=logout';
  };

  /* ==================== 启动 ==================== */
  (async () => {
    /* 先自动填主号 uid（每个使用者登录后各自的 uid） */
    const savedUid = localStorage.getItem(CFG.UID_KEY) || '';
    const liveUid = detectUid();
    if (liveUid) {
      setMainUid(liveUid);
    } else if (savedUid) {
      E('uid').value = savedUid;
    }
    E('uid').addEventListener('change', () => {
      const v = (E('uid').value || '').trim();
      if (/^\d+$/.test(v)) { setMainUid(v); toast('主号 uid 已保存：' + v); }
      else { toast('uid 必须是数字', true); }
    });

    const li = isLoggedIn();
    if (li) {
      log(`登录态 · ${currentUser() || '已登录'}${liveUid ? '（uid ' + liveUid + '）' : ''}`, 'ok');
      P.querySelector('[data-sec="signin"]').classList.add('open');
      P.querySelector('[data-sec="reg"]').classList.remove('open');
      refreshCap();
    } else {
      log('游客态 —— 可以直接跑推广注册', 'ok');
      log('签到需要登录', 'wa');
      P.querySelector('[data-sec="signin"]').classList.remove('open');
      P.querySelector('[data-sec="reg"]').classList.add('open');
      if (!getMainUid()) log('⚠ 还没设主号 uid，登录一次会自动填', 'wa');
    }
    const m = await refreshMoney();
    log(`金钱 ${m != null ? m : '?'}`, 'hi');
  })();

  }

})();
