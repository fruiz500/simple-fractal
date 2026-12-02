// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — AI text client (questions with an optional picture, answers as text).
// Same provider / key / model pattern as Simple Photo and Simple Equation Solver: the user brings a key for
// OpenAI, Google Gemini or OpenRouter, or runs Ollama on this computer. Keys are kept in this browser under the
// same names Simple Photo uses ('stitch-ai-keys'; a key saved by Simple Equation Solver, 'ses-ai-keys', is
// borrowed when there is none), so a key entered in one app is found by the others at the same site address.
// The key goes only to the chosen provider.
'use strict';

(function (SF) {
  const PROVIDERS = {
    openai: { label: 'OpenAI', style: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
    gemini: { label: 'Google Gemini', style: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' },
    openrouter: { label: 'OpenRouter', style: 'openai', base: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' },
    // Ollama on this computer, started with OLLAMA_ORIGINS=* so pages may call it. No key; nothing leaves the computer.
    ollama: { label: 'Ollama (this computer)', style: 'ollama', base: 'http://127.0.0.1:11434', model: '', local: true }
  };
  const TIMEOUT_MS = 180000;

  const rd = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } };
  const wr = (s, k, v) => { try { s.setItem(k, v); } catch (e) { /* storage refused */ } };
  const rm = (s, k) => { try { s.removeItem(k); } catch (e) { /* storage refused */ } };
  let local = null, session = null;
  try { local = window.localStorage; session = window.sessionStorage; } catch (e) { /* file:// in some browsers */ }

  const DEFAULT = () => ({ provider: 'openai', models: {}, bases: {}, remember: true });
  const cfg = DEFAULT();
  try { Object.assign(cfg, JSON.parse(rd(local, 'fractal-ai') || '{}')); } catch (e) { /* ignore */ }
  if (!PROVIDERS[cfg.provider]) cfg.provider = 'openai';
  let keys = {};
  try { keys = JSON.parse(rd(cfg.remember ? local : session, 'stitch-ai-keys') || '{}'); } catch (e) { keys = {}; }
  const saveCfg = () => wr(local, 'fractal-ai', JSON.stringify(cfg));
  const saveKeys = () => {
    // Keep keys saved by Simple Photo for other providers; write the set back where the "remember" choice says.
    rm(local, 'stitch-ai-keys'); rm(session, 'stitch-ai-keys');
    wr(cfg.remember ? local : session, 'stitch-ai-keys', JSON.stringify(keys));
  };
  const borrowed = (p) => { try { return JSON.parse(rd(local, 'ses-ai-keys') || '{}')[p] || ''; } catch (e) { return ''; } };
  const keyOf = (p) => keys[p] || borrowed(p) || '';
  const P = () => PROVIDERS[cfg.provider];
  const opts = () => ({
    key: keyOf(cfg.provider),
    model: cfg.models[cfg.provider] || P().model,
    base: String((cfg.bases && cfg.bases[cfg.provider]) || P().base).replace(/\/+$/, '')
  });

  function errorText(status, body) {
    let msg = '';
    try {
      let j = JSON.parse(body); if (Array.isArray(j)) j = j[0];
      msg = (j && j.error && (j.error.message || (typeof j.error === 'string' ? j.error : ''))) || (j && j.message) || '';
    } catch (e) { msg = String(body || '').slice(0, 300); }
    return `${status}${msg ? ': ' + msg : ''}`;
  }
  const b64 = (dataUrl) => String(dataUrl).replace(/^data:[^,]*,/, '');

  function buildRequest(o, q) {
    const style = P().style, J = { 'content-type': 'application/json' };
    if (style === 'gemini') {
      const parts = [{ text: q.text }];
      if (q.image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: b64(q.image) } });
      const gen = q.json ? { responseMimeType: 'application/json' } : {};
      return { url: `${o.base}/models/${encodeURIComponent(o.model)}:generateContent`, init: { method: 'POST',
        headers: Object.assign({ 'x-goog-api-key': o.key }, J),
        body: JSON.stringify({ systemInstruction: { parts: [{ text: q.system }] }, contents: [{ role: 'user', parts }], generationConfig: gen }) } };
    }
    if (style === 'ollama') {
      const user = { role: 'user', content: q.text };
      if (q.image) user.images = [b64(q.image)];
      const body = { model: o.model, stream: false, messages: [{ role: 'system', content: q.system }, user] };
      if (q.json) body.format = 'json';
      return { url: o.base + '/api/chat', init: { method: 'POST', headers: J, body: JSON.stringify(body) } };
    }
    const content = q.image ? [{ type: 'text', text: q.text }, { type: 'image_url', image_url: { url: q.image } }] : q.text;
    return { url: o.base + '/chat/completions', init: { method: 'POST', headers: Object.assign({ authorization: 'Bearer ' + o.key }, J),
      body: JSON.stringify({ model: o.model, messages: [{ role: 'system', content: q.system }, { role: 'user', content }] }) } };
  }

  function parseReply(j) {
    const style = P().style;
    let t = '';
    if (style === 'gemini') {
      const c = (j.candidates || [])[0];
      t = (c && c.content && c.content.parts ? c.content.parts : []).map((p) => p.text || '').join('');
      if (!t && j.promptFeedback && j.promptFeedback.blockReason) throw new Error('The provider blocked the request (' + j.promptFeedback.blockReason + ').');
    } else if (style === 'ollama') {
      t = (j.message && j.message.content) || '';
    } else {
      const m = ((j.choices || [])[0] || {}).message || {};
      t = Array.isArray(m.content) ? m.content.map((p) => p.text || '').join('') : (m.content || '');
    }
    t = String(t).trim();
    if (!t) throw new Error('The model returned no text.');
    return t;
  }

  const ctls = new Set();
  // q: { system, text, image (JPEG data URL or null), json (ask for JSON) } → the answer's text.
  async function ask(q, retry = false) {
    if (!retry) A.noImage = false;
    const o = opts(), p = P();
    if (!p.local && !o.key) throw new Error(`No key for ${p.label}. Open Settings below and paste it.`);
    if (!o.model) throw new Error('Choose a model in Settings (List shows the ones available).');
    const r = buildRequest(o, q);
    const ctl = new AbortController(); ctls.add(ctl);
    const timer = setTimeout(() => { ctl.timedOut = true; ctl.abort(); }, TIMEOUT_MS);
    try {
      let res;
      try { res = await fetch(r.url, Object.assign({}, r.init, { signal: ctl.signal })); } catch (e) {
        if (e && e.name === 'AbortError') throw new Error(ctl.timedOut ? `No answer within ${TIMEOUT_MS / 1000} s.` : 'Stopped.');
        throw new Error(p.local ? `Could not reach Ollama at ${o.base}. Is it running, started with OLLAMA_ORIGINS=* ?` : `Could not reach ${p.label}: check the connection.`);
      }
      const body = await res.text();
      if (!res.ok) {
        // A text-only model (DeepSeek, many local ones) refuses a picture: ask again without it.
        if (q.image && !retry && res.status >= 400 && res.status < 500 && /image|vision|multimodal|unknown variant|content/i.test(body)) {
          A.noImage = true;
          const text = q.text + '\n(No picture could be sent to this model: work from the words and settings alone.)';
          return await ask(Object.assign({}, q, { image: null, text }), true);
        }
        throw new Error(`${p.label} replied ${errorText(res.status, body)}`);
      }
      let j; try { j = JSON.parse(body); } catch (e) { throw new Error('The reply was not JSON: ' + body.slice(0, 200)); }
      return parseReply(j);
    } finally { clearTimeout(timer); ctls.delete(ctl); }
  }

  // Models that can read a picture and write text (Gemini and OpenAI lists cannot tell; they are filtered by name).
  async function listModels() {
    const o = opts(), p = P();
    if (!p.local && !o.key) throw new Error('Paste the key first.');
    let url = o.base + '/models', headers = { authorization: 'Bearer ' + o.key };
    if (p.style === 'gemini') { url = o.base + '/models?pageSize=1000'; headers = { 'x-goog-api-key': o.key }; }
    if (p.style === 'ollama') { url = o.base + '/api/tags'; headers = {}; }
    let res;
    try { res = await fetch(url, { headers }); } catch (e) {
      throw new Error(p.local ? `Could not reach Ollama at ${o.base}. Is it running, started with OLLAMA_ORIGINS=* ?` : `Could not reach ${p.label}.`);
    }
    const body = await res.text();
    if (!res.ok) throw new Error(`${p.label} replied ${errorText(res.status, body)}`);
    const j = JSON.parse(body);
    let list;
    if (p.style === 'ollama') list = (j.models || []).map((m) => m.name || m.model);
    else if (p.style === 'gemini') list = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, '')).filter((n) => /gemini/i.test(n) && !/image|tts|embed/i.test(n));
    else if (cfg.provider === 'openrouter') list = (j.data || []).filter((m) => {
      const a = m.architecture || {};
      return (!a.input_modalities || a.input_modalities.includes('image')) && (!a.output_modalities || a.output_modalities.includes('text'));
    }).map((m) => m.id);
    else list = (j.data || []).map((m) => m.id).filter((id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/image|audio|realtime|tts|transcribe|search/.test(id));
    return list.filter(Boolean).sort();
  }

  const A = SF.ai = {
    PROVIDERS, ask, listModels, noImage: false,
    stop() { for (const c of ctls) c.abort(); },
    get busy() { return ctls.size > 0; },
    get provider() { return cfg.provider; },
    set provider(v) { if (PROVIDERS[v]) { cfg.provider = v; saveCfg(); } },
    get model() { return opts().model; },
    set model(v) { cfg.models[cfg.provider] = String(v || '').trim(); saveCfg(); },
    get base() { return opts().base; },
    set base(v) { v = String(v || '').trim().replace(/\/+$/, ''); if (v && v !== P().base) cfg.bases[cfg.provider] = v; else delete cfg.bases[cfg.provider]; saveCfg(); },
    get isLocal() { return !!P().local; },
    get hasKey() { return !!P().local || !!keyOf(cfg.provider); },
    get keyHint() { const k = keyOf(cfg.provider); return k ? '…' + k.slice(-4) : ''; },
    setKey(k) { k = String(k || '').trim(); if (k) { keys[cfg.provider] = k; saveKeys(); } },
    get remember() { return cfg.remember; },
    setRemember(on) { cfg.remember = !!on; saveCfg(); saveKeys(); },
    forget() {
      keys = {}; rm(local, 'stitch-ai-keys'); rm(session, 'stitch-ai-keys'); rm(local, 'fractal-ai');
      Object.assign(cfg, DEFAULT());
    }
  };
})(window.SF);
