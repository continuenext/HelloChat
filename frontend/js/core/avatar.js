import { esc } from './dom.js';
import { GRADS } from './constants.js';
import { firstChar } from './format.js';

export function avatarHtml(entity, cls = '', online = false) {
  const color = (entity && entity.color) || GRADS[0];
  const emoji = (entity && entity.emoji) || firstChar(entity && entity.name);
  const presence = entity && entity.presence;
  const isOnline = Boolean(online || presence === 'ONLINE' || presence === 'BUSY');
  const busy = presence === 'BUSY';
  const image = entity && entity.avatarUrl
    ? '<img src="' + esc(entity.avatarUrl) + '" alt="">' : esc(emoji);
  return '<div class="avatar ' + cls + '" style="background:' + color + '">' +
    image + (isOnline ? '<span class="online-dot' + (busy ? ' busy' : '') + '"></span>' : '') +
    '</div>';
}
