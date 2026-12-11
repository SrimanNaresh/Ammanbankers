export const toast = (message, type = 'ok') => window.dispatchEvent(new CustomEvent('ab:toast', { detail: { message, type } }));
