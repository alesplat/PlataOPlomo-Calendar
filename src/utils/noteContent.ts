export function isNoteContentEmpty(html?: string | null): boolean {
  if (!html) return true;
  if (/<(?:img|table|hr)\b|\bdata-note-textbox\b|\bdata-type=["'](?:date-section|taskItem)["']/i.test(html)) {
    return false;
  }
  return !html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;|&#x0*a0;|[\u200B\uFEFF]/gi, ' ')
    .trim();
}
