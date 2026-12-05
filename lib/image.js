import fs from 'node:fs';
import path from 'node:path';
import { getSettings, addUsage } from './store.js';
import { safeName, uid, truncate } from './util.js';

const PALETTE = ['#000000', '#ffffff', '#ff3366', '#00d4aa', '#ffcc00', '#b45700'];

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function demoSvg(prompt, width, height, index) {
  const seed = hashString(`${prompt}-${index}`);
  const accent = ['#ff3366', '#00d4aa', '#ffcc00', '#b45700'][seed % 4];
  const variant = (seed >> 5) % 3;
  const w = width;
  const h = height;
  const art = h - 132;
  const shapes = [];

  const cols = 8;
  const rows = 8;
  for (let c = 1; c < cols; c += 1) {
    shapes.push(`<line x1="${(c * w / cols).toFixed(1)}" y1="0" x2="${(c * w / cols).toFixed(1)}" y2="${art}" stroke="#000" stroke-opacity="0.07"/>`);
  }
  for (let r = 1; r < rows; r += 1) {
    shapes.push(`<line x1="0" y1="${(r * art / rows).toFixed(1)}" x2="${w}" y2="${(r * art / rows).toFixed(1)}" stroke="#000" stroke-opacity="0.07"/>`);
  }

  if (variant === 0) {
    shapes.push(`<rect x="${w * 0.08}" y="${art * 0.2}" width="${w * 0.4}" height="${art * 0.5}" fill="#000"/>`);
    shapes.push(`<circle cx="${w * 0.7}" cy="${art * 0.44}" r="${w * 0.16}" fill="${accent}"/>`);
    shapes.push(`<rect x="${w * 0.62}" y="${art * 0.68}" width="${w * 0.22}" height="${w * 0.07}" fill="#000"/>`);
    shapes.push(`<line x1="${w * 0.56}" y1="${art * 0.1}" x2="${w * 0.93}" y2="${art * 0.66}" stroke="#000" stroke-width="6"/>`);
    shapes.push(`<rect x="${w * 0.08}" y="${art * 0.2}" width="${w * 0.4}" height="${w * 0.035}" fill="${accent}"/>`);
  } else if (variant === 1) {
    shapes.push(`<rect x="${w * 0.56}" y="0" width="${w * 0.36}" height="${art * 0.72}" fill="#000"/>`);
    shapes.push(`<rect x="${w * 0.05}" y="${art * 0.12}" width="${w * 0.44}" height="${w * 0.09}" fill="${accent}"/>`);
    shapes.push(`<circle cx="${w * 0.74}" cy="${art * 0.36}" r="${w * 0.13}" fill="#fff" stroke="#000" stroke-width="3"/>`);
    shapes.push(`<rect x="${w * 0.05}" y="${art * 0.42}" width="${w * 0.34}" height="${art * 0.32}" fill="#fff" stroke="#000" stroke-width="4"/>`);
    shapes.push(`<rect x="${w * 0.09}" y="${art * 0.5}" width="${w * 0.1}" height="${w * 0.1}" fill="${accent}"/>`);
    shapes.push(`<rect x="${w * 0.05}" y="${art * 0.78}" width="${w * 0.62}" height="6" fill="#000"/>`);
  } else {
    shapes.push(`<rect x="${w * 0.08}" y="${art * 0.1}" width="${w * 0.84}" height="${art * 0.66}" fill="#fff" stroke="#000" stroke-width="6"/>`);
    shapes.push(`<rect x="${w * 0.08}" y="${art * 0.1}" width="${w * 0.2}" height="${art * 0.66}" fill="#000"/>`);
    shapes.push(`<circle cx="${w * 0.56}" cy="${art * 0.44}" r="${w * 0.18}" fill="${accent}" stroke="#000" stroke-width="4"/>`);
    shapes.push(`<rect x="${w * 0.64}" y="${art * 0.62}" width="${w * 0.2}" height="${w * 0.06}" fill="#000"/>`);
    shapes.push(`<line x1="${w * 0.32}" y1="${art * 0.12}" x2="${w * 0.52}" y2="${art * 0.74}" stroke="#000" stroke-width="8"/>`);
  }

  const caption = truncate(prompt, 78, '…');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="100%" height="100%" fill="#ffffff"/>
  ${shapes.join('\n  ')}
  <text x="${w * 0.08}" y="${art - 18}" fill="#000" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="13" font-weight="700" letter-spacing="4">CUTI / DEMO ${String(index + 1).padStart(2, '0')}</text>
  <rect x="0" y="${art}" width="${w}" height="132" fill="#000000"/>
  <text x="40" y="${art + 40}" fill="${accent}" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="13" font-weight="700" letter-spacing="4">GENERATED COMPOSITION</text>
  <text x="40" y="${art + 84}" fill="#ffffff" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="26" font-weight="700">${esc(caption)}</text>
  <rect x="${w - 72}" y="${art + 30}" width="30" height="30" fill="${accent}"/>
</svg>`;
}

function parseSize(size) {
  const m = String(size || '').match(/^(\d{2,4})x(\d{2,4})$/);
  if (!m) return { width: 1024, height: 1024 };
  const width = Math.min(2048, Math.max(256, Number(m[1])));
  const height = Math.min(2048, Math.max(256, Number(m[2])));
  return { width, height };
}

function imageName(prompt) {
  return `${safeName(prompt, 'image').slice(0, 36)}-${Date.now().toString(36)}`;
}

export async function generateImages({
  prompt,
  size = '1024x1024',
  count = 1,
  providerId,
  model,
  workspaceDir,
  conversationId = '',
  saveSubdir = 'images'
}) {
  if (!prompt || !String(prompt).trim()) throw new Error('图片提示词不能为空');
  const settings = getSettings();
  const provider = settings.providers.find((p) => p.id === providerId)
    || settings.providers.find((p) => p.id === settings.activeProviderId)
    || settings.providers[0];
  const n = Math.min(4, Math.max(1, Number(count) || 1));
  const { width, height } = parseSize(size);
  const subdir = path.join(workspaceDir, saveSubdir);
  fs.mkdirSync(subdir, { recursive: true });
  const files = [];

  if (provider.type === 'demo') {
    for (let i = 0; i < n; i += 1) {
      const name = `${imageName(prompt)}-${i + 1}.svg`;
      const abs = path.join(subdir, name);
      fs.writeFileSync(abs, demoSvg(prompt, width, height, i), 'utf8');
      files.push({ name, relativePath: path.relative(workspaceDir, abs).replace(/\\/g, '/'), absolutePath: abs, mime: 'image/svg+xml' });
    }
    addUsage({ providerId: provider.id, providerName: provider.name, model: 'cuti-demo-image', totalTokens: 0, promptTokens: 0, completionTokens: 0, conversationId, kind: 'image' });
    return { files, demo: true, note: '演示引擎生成了本地 SVG 构图，不调用外部图片 API。' };
  }

  if (!provider.baseUrl || !provider.apiKey) {
    throw new Error(`提供商「${provider.name}」缺少 Base URL 或 API Key，请先在设置中配置。`);
  }
  const imageModel = model || provider.imageModel || 'gpt-image-1';
  const url = `${provider.baseUrl.replace(/\/+$/, '')}/images/generations`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${provider.apiKey}`
    },
    body: JSON.stringify({
      model: imageModel,
      prompt: String(prompt),
      n,
      size,
      response_format: 'b64_json'
    }),
    signal: AbortSignal.timeout(180000)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok) {
    throw new Error(`图片接口返回 ${res.status}：${truncate(data?.error?.message || text, 800)}`);
  }
  const items = Array.isArray(data?.data) ? data.data : [];
  if (!items.length) throw new Error('图片接口没有返回图片数据，请确认模型支持 /images/generations。');

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    let buffer;
    let ext = 'png';
    if (item.b64_json) {
      buffer = Buffer.from(item.b64_json, 'base64');
    } else if (item.url) {
      const imgRes = await fetch(item.url, { signal: AbortSignal.timeout(120000) });
      if (!imgRes.ok) throw new Error(`下载生成图片失败：${imgRes.status}`);
      buffer = Buffer.from(await imgRes.arrayBuffer());
      const type = imgRes.headers.get('content-type') || '';
      if (type.includes('webp')) ext = 'webp';
      else if (type.includes('jpeg')) ext = 'jpg';
    } else {
      continue;
    }
    const name = `${imageName(prompt)}-${i + 1}.${ext}`;
    const abs = path.join(subdir, name);
    fs.writeFileSync(abs, buffer);
    files.push({ name, relativePath: path.relative(workspaceDir, abs).replace(/\\/g, '/'), absolutePath: abs, mime: `image/${ext === 'jpg' ? 'jpeg' : ext}` });
  }
  if (!files.length) throw new Error('图片接口返回内容中没有可保存的图像。');
  const usage = data?.usage || {};
  addUsage({
    providerId: provider.id,
    providerName: provider.name,
    model: imageModel,
    totalTokens: Number(usage.total_tokens) || 0,
    promptTokens: Number(usage.input_tokens) || 0,
    completionTokens: Number(usage.output_tokens) || 0,
    conversationId,
    kind: 'image'
  });
  return { files, demo: false, note: `使用 ${provider.name} · ${imageModel} 生成。` };
}
