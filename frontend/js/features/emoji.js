import { $ } from '../core/dom.js';
import { EMOJIS } from '../core/constants.js';

export function createEmojiFeature() {
  let open = false;

  function show() {
    const pop = $('#emojiPop');
    pop.classList.remove('hidden');
    pop.innerHTML = '<div class="emoji-grid">' + EMOJIS.map((emoji) =>
      '<button class="emoji-cell" data-action="insert-emoji" data-emoji="' + emoji + '">' + emoji + '</button>').join('') + '</div>';
  }

  function hide() {
    $('#emojiPop').classList.add('hidden');
  }

  function insert(emoji) {
    const input = $('#msgInput');
    if (!input) return;
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
    input.focus();
    input.selectionStart = input.selectionEnd = start + emoji.length;
    open = false;
    hide();
  }

  function toggle() {
    open = !open;
    if (open) show(); else hide();
  }

  function closeOnOutside(target) {
    if (!open) return;
    if ($('#emojiPop').contains(target)) return;
    if (target.closest && target.closest('[data-action="tool-emoji"]')) return;
    open = false;
    hide();
  }

  function restore() {
    if (open) show(); else hide();
  }

  return { insert, toggle, closeOnOutside, restore, isOpen: () => open };
}
