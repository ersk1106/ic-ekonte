(() => {
  window.__prompts = []; window.__saved = [];
  const sample = async (input, o = {}) => { window.__prompts.push({ input, images: o.images && o.images.length }); const t = window.__nextText || '【資料の要点】サンプル\n【構成案】5章・約5分\n【決めたいこと】1. 尺は5分でよいですか？'; o.onText && o.onText({ text: t, delta: t }); return { text: t, truncated: false }; };
  sample.json = async (input, o = {}) => { window.__prompts.push({ input, images: o.images && o.images.length }); const r = window.__nextJson ? window.__nextJson(input) : {}; o.onText && o.onText({ text: 'x'.repeat(300), delta: 'x' }); return r; };
  sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 20, maxInputBytes: 2e7, mediaTypes: ['image/jpeg', 'image/png'] }, tools: { maxCount: 8 } });
  const downloads = { save: async (r) => { window.__saved.push(r); return { status: 'saved' }; } };
  window.claude = { use: async (n) => ({ sample, downloads }[n] || null) };
})();
