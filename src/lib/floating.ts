/**
 * The floating chat box lies over the page. `--float-base` is the height of its input and suggestions,
 * which the page always keeps free; `--float-reply` is the reply card above them, which the scrolling
 * areas (`v-end`) add as room at their end, so the last row can always be scrolled clear of it.
 */
const root = () => document.documentElement.style;

export const setFloatBase = (px: number) => {
  if (px) root().setProperty('--float-base', `${px}px`); else root().removeProperty('--float-base');
};

/** Set the reply card's height; an area that was scrolled to its end stays there. */
export const keepEndInView = (px: number) => {
  const atEnd = [...document.querySelectorAll<HTMLElement>('.v-end')].filter(e => e.scrollTop > 0 && e.scrollTop + e.clientHeight >= e.scrollHeight - 4);
  if (px) root().setProperty('--float-reply', `${px}px`); else root().removeProperty('--float-reply');
  atEnd.forEach(e => { e.scrollTop = e.scrollHeight; });
};
