import { $ } from './dom.js';

export function showModal(html) {
  const root = $('#modalRoot');
  root.classList.remove('hidden');
  root.innerHTML = '<div class="modal">' + html + '</div>';
}

export function showToast(message) {
  const root = $('#toastRoot');
  const element = document.createElement('div');
  element.className = 'toast';
  element.textContent = message;
  root.appendChild(element);
  setTimeout(() => {
    element.classList.add('out');
    setTimeout(() => element.remove(), 280);
  }, 2300);
}
