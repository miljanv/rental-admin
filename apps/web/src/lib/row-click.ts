import type { MouseEvent } from 'react';

const INTERACTIVE = 'button, a, input, select, textarea, label, [role="menuitem"], [role="menu"]';

/**
 * A table row that opens its record on click, except when the click was meant for a button,
 * link or menu inside the row (menus render in a portal but their clicks still bubble here).
 */
export const openRowOnClick =
  (open: () => void) =>
  (event: MouseEvent<HTMLElement>): void => {
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) {
      return;
    }

    open();
  };
