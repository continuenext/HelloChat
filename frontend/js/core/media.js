import { esc } from './dom.js';
import { showModal, showToast } from './ui.js';

export function imageDownloadName(url, blobType) {
  let name = 'hellochat-image';
  try {
    const parsed = new URL(url, window.location.href);
    const key = parsed.searchParams.get('key') || parsed.pathname;
    const raw = key.split('/').pop() || '';
    const safe = raw.replace(/[^\w.\-]/g, '_').replace(/^\.+/, '');
    if (safe) name = safe;
  } catch (e) {
    // 使用默认文件名
  }
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
    const subtype = String(blobType || '').split('/')[1] || 'png';
    const type = subtype.split('+')[0].replace(/[^a-z0-9]/gi, '') || 'png';
    const ext = type === 'jpeg' ? 'jpg' : type;
    name += '.' + ext;
  }
  return name;
}

export async function downloadImage(url) {
  if (!url) return;
  try {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('download failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = imageDownloadName(url, blob.type);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast('图片已开始下载');
  } catch (e) {
    // fetch 不可用时交给浏览器按下载属性处理
    const link = document.createElement('a');
    link.href = url;
    link.download = imageDownloadName(url, '');
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('已开始下载');
  }
}

export function openImagePreview(url) {
  if (!url) return;
  showModal(
    '<h3>图片预览</h3>' +
    '<div class="image-preview-wrap"><img class="image-preview" src="' + esc(url) + '" alt=""></div>' +
    '<div class="modal-actions">' +
      '<button type="button" class="btn-soft" data-action="download-image" data-url="' +
        esc(url) + '">下载</button>' +
      '<button type="button" class="btn-soft" data-action="modal-close">关闭</button>' +
    '</div>'
  );
}
