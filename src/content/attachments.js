// 附件读取：文件 / 图片 → 可发送、可持久化的附件对象。
// 只在函数内部触碰浏览器 API（FileReader / canvas），导入时无副作用。

import { LIMITS } from '../shared/config.js';
import { truncateText } from '../shared/text.js';

/** 视为文本文件的扩展名（MIME 不可靠时的兜底） */
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'jsonl', 'csv', 'tsv', 'log', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'c', 'h', 'cpp', 'hpp', 'cc', 'java', 'go', 'rs', 'rb', 'php',
  'sh', 'bat', 'ps1', 'sql', 'html', 'htm', 'css', 'scss', 'less', 'vue', 'svelte', 'swift', 'kt', 'lua', 'r'
]);

const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|bmp)$/i;

export function makeAttachmentId() {
  return 'a_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

export function isImageFile(file) {
  return !!file && IMAGE_TYPES.test(file.type || '');
}

export function isTextFile(file) {
  if (!file) return false;
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('text/')) return true;
  if (/^application\/(json|xml|javascript|typescript|x-yaml|yaml|x-sh|sql)$/.test(type)) return true;
  const name = String(file.name || '');
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && TEXT_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return true;
  // 无扩展名且无 MIME 的小文件按文本尝试（README、LICENSE 等）
  return !type && dot < 0 && file.size <= 64 * 1024;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败：' + (file.name || '未命名')));
    reader.readAsDataURL(file);
  });
}

/** 把图片压缩到最长边 IMAGE_DOWNSCALE_PX 的 JPEG（透明底填白） */
async function downscaleImage(file) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // 少数格式 createImageBitmap 不支持：退回 <img> 解码
    bitmap = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('无法解码图片：' + (file.name || '未命名')));
      };
      img.src = url;
    });
  }

  const width = bitmap.width || bitmap.naturalWidth || 0;
  const height = bitmap.height || bitmap.naturalHeight || 0;
  if (!width || !height) throw new Error('无法读取图片尺寸：' + (file.name || '未命名'));

  const scale = Math.min(1, LIMITS.IMAGE_DOWNSCALE_PX / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前页面不支持图片压缩');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (typeof bitmap.close === 'function') {
    try {
      bitmap.close();
    } catch {
      // 忽略
    }
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

/**
 * 读取图片附件。小图保留原格式（含 GIF 动图），大图压缩成 JPEG。
 * @returns {Promise<{kind:'image', id:string, name:string, dataUrl:string}>}
 */
export async function readImageAttachment(file) {
  if (file.size > LIMITS.MAX_IMAGE_BYTES) {
    throw new Error('图片「' + (file.name || '未命名') + '」超过 ' + Math.round(LIMITS.MAX_IMAGE_BYTES / 1024 / 1024) + 'MB，未添加');
  }
  const original = await fileToDataUrl(file);
  let dataUrl = original;
  if (file.size > LIMITS.IMAGE_KEEP_BYTES || /image\/bmp/i.test(file.type || '')) {
    try {
      const compressed = await downscaleImage(file);
      if (compressed && compressed.length < original.length) dataUrl = compressed;
    } catch {
      // 压缩失败时保留原图（只要不超持久化上限）
      if (original.length > 2_000_000) throw new Error('图片「' + (file.name || '未命名') + '」过大且无法压缩，未添加');
    }
  }
  return { kind: 'image', id: makeAttachmentId(), name: file.name || '图片', dataUrl };
}

/**
 * 读取文本文件附件（截断到 MAX_FILE_CHARS）。
 * @returns {Promise<{kind:'file', id:string, name:string, text:string}>}
 */
export async function readTextAttachment(file) {
  if (file.size > LIMITS.MAX_FILE_BYTES) {
    throw new Error('文件「' + (file.name || '未命名') + '」超过 ' + Math.round(LIMITS.MAX_FILE_BYTES / 1024) + 'KB，未添加');
  }
  const raw = await file.text();
  const text = truncateText(raw, LIMITS.MAX_FILE_CHARS).text;
  if (!text.trim()) throw new Error('文件「' + (file.name || '未命名') + '」没有可读文本，未添加');
  return { kind: 'file', id: makeAttachmentId(), name: file.name || '文件', text };
}

/**
 * 把一组 File 转成附件对象；不支持的类型 / 超限的逐个报错（不中断其它文件）。
 * @returns {Promise<{added: Array, errors: string[]}>}
 */
export async function readFiles(files) {
  const added = [];
  const errors = [];
  for (const file of Array.from(files || [])) {
    try {
      if (isImageFile(file)) added.push(await readImageAttachment(file));
      else if (isTextFile(file)) added.push(await readTextAttachment(file));
      else errors.push('不支持的文件类型：' + (file.name || file.type || '未知') + '（支持图片与文本类文件）');
    } catch (error) {
      errors.push(error && error.message ? error.message : String(error));
    }
  }
  return { added, errors };
}