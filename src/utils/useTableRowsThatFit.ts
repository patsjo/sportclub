import { useCallback, useEffect, useState } from 'react';

interface IOptions {
  /** Space kept free above and below the dialog */
  margin?: number;
  /** Used until a row is rendered and can be measured */
  fallbackRowHeight?: number;
  minRows?: number;
  /**
   * The dialog has a fixed height (ScrollBodyModal $fixedHeight): the rows fill what is left of its body, the dialog
   * doesn't change with them (no loop of a dialog and a page size changing each other)
   */
  fixedDialog?: boolean;
}

/**
 * The number of table rows per page that fill the height of the window, for tables with pages but
 * without scroll. Measures the dialog (or the element) the table is in: everything except the table
 * body (title, filters, table header, pagination, buttons) is kept, the rest is filled with rows.
 * Put tableRef on an element around the table. A callback ref, since a dialog mounts its content
 * after the first render. A dialog whose body scrolls (ScrollBodyModal, the frame stops at its max
 * height) is measured with what is scrolled out of sight, and rows of different heights (two lines in
 * some) by their average height.
 */
export const useTableRowsThatFit = ({
  margin = 12,
  fallbackRowHeight = 39,
  minRows = 5,
  fixedDialog = false
}: IOptions = {}) => {
  const [pageSize, setPageSize] = useState(minRows);
  const [element, tableRef] = useState<HTMLElement | null>(null);

  const measure = useCallback(() => {
    const tbody = element?.querySelector<HTMLElement>('.ant-table-tbody');
    if (!element || !tbody) return;
    const frame = element.closest<HTMLElement>('.ant-modal-container, .ant-modal-content') ?? element;
    const rows = tbody.querySelectorAll<HTMLElement>('tr.ant-table-row');
    const rowHeight = rows.length > 0 ? tbody.offsetHeight / rows.length : fallbackRowHeight;
    // The part of a scrolling body that is out of sight is part of the dialog too
    const body = frame.querySelector<HTMLElement>('.ant-modal-body');
    let fit: number;
    if (fixedDialog && body) {
      // The content of the body from its top (also when scrolled, a sticky top moves) to the end of the last part
      const style = getComputedStyle(body);
      const contentTop =
        body.getBoundingClientRect().top + body.clientTop + parseFloat(style.paddingTop) - body.scrollTop;
      const last = [...body.children].reverse().find(child => child.getBoundingClientRect().height > 0);
      const contentBottom = last
        ? last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(last).marginBottom)
        : contentTop;
      const space = body.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const other = contentBottom - contentTop - tbody.offsetHeight;
      fit = Math.max(minRows, Math.floor((space - other) / rowHeight));
    } else {
      const hidden = body ? body.scrollHeight - body.clientHeight : 0;
      const chrome = frame.offsetHeight + hidden - tbody.offsetHeight;
      fit = Math.max(minRows, Math.floor((window.innerHeight - 2 * margin - chrome) / rowHeight));
    }
    setPageSize(current => (current === fit ? current : fit));
  }, [element, fallbackRowHeight, fixedDialog, margin, minRows]);

  useEffect(() => {
    if (!element) return;
    const frame = element.closest<HTMLElement>('.ant-modal-container, .ant-modal-content') ?? element;
    // The dialog changes size when the rows, filters or alerts change, and so does the window
    const observer = new ResizeObserver(() => measure());
    observer.observe(frame);
    // The table changes height inside a dialog that has stopped growing (the body scrolls)
    observer.observe(element);
    // A dialog of fixed height doesn't change with its content: the parts of the body (filters, alerts) are watched
    const body = fixedDialog ? frame.querySelector<HTMLElement>('.ant-modal-body') : null;
    const observeParts = () => body && [...body.children].forEach(child => observer.observe(child));
    observeParts();
    const parts = new MutationObserver(() => {
      observeParts();
      measure();
    });
    if (body) parts.observe(body, { childList: true });
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      parts.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [element, fixedDialog, measure]);

  return { pageSize, tableRef };
};
