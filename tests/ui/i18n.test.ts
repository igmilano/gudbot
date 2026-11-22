// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectLang, formatCountdown, formatReset, getLang, setLang, STRINGS, t } from '../../src/ui/i18n';

afterEach(() => {
  setLang('es');
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('STRINGS', () => {
  it('has non-empty es and en for every key, without em dashes', () => {
    for (const [key, text] of Object.entries(STRINGS)) {
      for (const lang of ['es', 'en'] as const) {
        expect(text[lang], `${key}.${lang}`).toBeTruthy();
        expect(text[lang], `${key}.${lang}`).not.toContain('—');
      }
    }
  });

  it('defines the keys the home screen needs', () => {
    for (const key of ['left', 'reset', 'countdown', 'notice_short', 'consent', 'headline', 'send', 'placeholder', 'total']) {
      expect(STRINGS).toHaveProperty(key);
    }
  });

  it('keeps the emphasized part as the tail of the headline', () => {
    for (const lang of ['es', 'en'] as const) {
      expect(STRINGS.headline[lang].endsWith(STRINGS.headline_em[lang])).toBe(true);
    }
  });
});

describe('t', () => {
  it('fills variables in the current language', () => {
    setLang('es');
    expect(t('left', { n: 212 })).toBe('Quedan 212 bots por hoy');
    setLang('en');
    expect(t('left', { n: 212 })).toBe('212 bots left today');
  });

  it('returns the fixed copy', () => {
    setLang('es');
    expect(t('notice_short')).toBe('Revisión básica. No reemplaza una auditoría.');
    expect(t('headline')).toBe('Mandá un bot bueno antes de que lleguen los malos.');
    expect(t('send')).toBe('Mandar bot');
    expect(t('consent')).toBe('Es mi sitio o tengo permiso para revisarlo');
    setLang('en');
    expect(t('notice_short')).toBe("Basic check. It doesn't replace an audit.");
    expect(t('headline')).toBe('Send a good bot before the bad ones show up.');
    expect(t('send')).toBe('Send bot');
    expect(t('consent')).toBe("It's my site or I have permission to check it");
    expect(t('sub')).toBe('It looks at your site the way a bad bot would: open files, leaked keys, exposed panels. Then it tells you what it found and how to close it.');
  });
});

describe('formatReset', () => {
  it('uses "a la" for one o\'clock in Spanish', () => {
    expect(formatReset('2026-11-22T00:00:00Z', 'es', 'Europe/Madrid')).toBe('Hay 300 bots por día. Se renuevan a la 01:00 (GMT+1).');
  });

  it('uses "a las" for other hours in Spanish', () => {
    expect(formatReset('2026-11-22T00:00:00Z', 'es', 'America/Argentina/Buenos_Aires')).toBe('Hay 300 bots por día. Se renuevan a las 21:00 (GMT-3).');
  });

  it('formats English in 24 h', () => {
    expect(formatReset('2026-11-22T00:00:00Z', 'en', 'America/Argentina/Buenos_Aires')).toBe('There are 300 bots per day. They reset at 21:00 (GMT-3).');
  });

  it('uses the given daily limit', () => {
    expect(formatReset('2026-11-22T00:00:00Z', 'en', 'Europe/Madrid', 150)).toBe('There are 150 bots per day. They reset at 01:00 (GMT+1).');
  });

  it('shows a half-hour offset', () => {
    expect(formatReset('2026-11-22T00:00:00Z', 'en', 'Asia/Kolkata')).toBe('There are 300 bots per day. They reset at 05:30 (GMT+5:30).');
  });

  it('uses the visitor\'s zone when none is given', () => {
    const visitorZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(formatReset('2026-11-22T00:00:00Z', 'en')).toBe(formatReset('2026-11-22T00:00:00Z', 'en', visitorZone));
  });
});

describe('formatCountdown', () => {
  it('shows hours and minutes', () => {
    expect(formatCountdown(11_520_000, 'es')).toBe('Vuelven en 3 h 12 min');
    expect(formatCountdown(11_520_000, 'en')).toBe("They're back in 3 h 12 min");
  });

  it('rounds partial minutes up and drops empty hours', () => {
    expect(formatCountdown(61_000, 'es')).toBe('Vuelven en 2 min');
  });
});

describe('detectLang and setLang', () => {
  it('prefers the stored choice', () => {
    localStorage.setItem('lang', 'en');
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR');
    expect(detectLang()).toBe('en');
  });

  it('falls back to the browser language', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR');
    expect(detectLang()).toBe('es');
  });

  it('falls back to English for other browser languages', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-FR');
    expect(detectLang()).toBe('en');
  });

  it('updates the document language without storing a detected language', () => {
    setLang('en');
    expect(getLang()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('lang')).toBeNull();
  });

  it('stores the language when asked to remember it', () => {
    setLang('en', { remember: true });
    expect(localStorage.getItem('lang')).toBe('en');
  });
});
