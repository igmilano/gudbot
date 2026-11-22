import { REPORT_TTL_S } from '../../shared/config';
import type { ApiError } from '../api';
import { t } from '../i18n';

const DAYS = Math.round(REPORT_TTL_S / 86400);

function errorKey(error: ApiError): string {
  switch (error.error) {
    case 'expired':
      return 'share_expired';
    case 'network':
    case 'unavailable':
      return `err_${error.error}`;
    default:
      return 'share_failed';
  }
}

/**
 * The share action of a finished report. `create` stores the report and returns its URL; once it succeeds, later
 * clicks copy the same URL. Returns a function that redraws the texts in the current language.
 */
export function mountShare(el: HTMLElement, create: () => Promise<string | ApiError>): () => void {
  const button = document.createElement('button');
  button.type = 'button';
  const note = document.createElement('span');
  note.className = 'mono';
  const field = document.createElement('input');
  field.className = 'mono';
  field.readOnly = true;
  field.hidden = true;
  field.addEventListener('focus', () => field.select());
  const status = document.createElement('p');
  status.className = 'mono';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  let url: string | undefined;
  let statusKey = '';
  let busy = false;
  const sync = () => {
    button.textContent = t('share');
    note.textContent = t('share_lasts', { n: DAYS });
    field.setAttribute('aria-label', t('share_label'));
    status.textContent = statusKey ? t(statusKey) : '';
  };
  const say = (key: string) => {
    statusKey = key;
    sync();
  };

  // The button stays enabled while busy so it keeps keyboard focus; a second click is simply ignored.
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      if (url === undefined) {
        const created = await create();
        if (typeof created !== 'string') return say(errorKey(created));
        url = created;
        field.value = url;
        field.hidden = false;
      }
      const copied = await (navigator.clipboard?.writeText(url).then(() => true, () => false) ?? false);
      say(copied ? 'share_copied' : 'share_copy_manual');
      if (!copied) field.focus();
    } finally {
      busy = false;
      button.removeAttribute('aria-busy');
    }
  });

  const row = document.createElement('div');
  row.className = 'row';
  row.appendChild(button);
  row.appendChild(note);
  el.replaceChildren(row, field, status);
  sync();
  return sync;
}
