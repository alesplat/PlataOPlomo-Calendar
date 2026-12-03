export interface EmbeddedDateBlockData {
  syncGroupId: string;
  dateIso: string;
  title: string;
  innerHtml: string;
  startTime?: string;
  endTime?: string;
}

function parseHtmlContainer(html: string): HTMLDivElement {
  const container = document.createElement('div');
  container.innerHTML = html || '';
  return container;
}

export function hasSyncedDateBlock(html: string | undefined | null, syncGroupId: string): boolean {
  if (!html || !syncGroupId) return false;
  return html.includes(`data-sync-group="${syncGroupId}"`);
}

export function extractSyncedDateBlocks(html: string | undefined | null): EmbeddedDateBlockData[] {
  if (!html || !html.includes('data-sync-group=')) return [];
  const container = parseHtmlContainer(html);
  const blocks = container.querySelectorAll<HTMLElement>(
    'div[data-type="date-section"][data-sync-group]'
  );
  const result: EmbeddedDateBlockData[] = [];
  blocks.forEach((el) => {
    const syncGroupId = el.getAttribute('data-sync-group') || '';
    if (!syncGroupId) return;
    result.push({
      syncGroupId,
      dateIso: el.getAttribute('data-date') || '',
      title: el.getAttribute('data-title') || '',
      innerHtml: el.innerHTML,
      startTime: el.getAttribute('data-start-time') || undefined,
      endTime: el.getAttribute('data-end-time') || undefined,
    });
  });
  return result;
}

export function updateSyncedDateBlockInHtml(
  html: string,
  syncGroupId: string,
  next: { title?: string; innerHtml?: string; startTime?: string; endTime?: string }
): string | null {
  if (!html || !html.includes(`data-sync-group="${syncGroupId}"`)) return null;
  const container = parseHtmlContainer(html);
  const blocks = container.querySelectorAll<HTMLElement>(
    `div[data-type="date-section"][data-sync-group="${CSS.escape(syncGroupId)}"]`
  );
  if (blocks.length === 0) return null;

  let changed = false;
  blocks.forEach((el) => {
    if (next.title !== undefined && (el.getAttribute('data-title') || '') !== next.title) {
      el.setAttribute('data-title', next.title);
      changed = true;
    }
    if (next.startTime !== undefined) {
      const current = el.getAttribute('data-start-time') || '';
      if (current !== next.startTime) {
        if (next.startTime) {
          el.setAttribute('data-start-time', next.startTime);
        } else {
          el.removeAttribute('data-start-time');
        }
        changed = true;
      }
    }
    if (next.endTime !== undefined) {
      const current = el.getAttribute('data-end-time') || '';
      if (current !== next.endTime) {
        if (next.endTime) {
          el.setAttribute('data-end-time', next.endTime);
        } else {
          el.removeAttribute('data-end-time');
        }
        changed = true;
      }
    }
    if (next.innerHtml !== undefined) {
      const normalized = next.innerHtml.trim() ? next.innerHtml : '<p></p>';
      if (el.innerHTML !== normalized) {
        el.innerHTML = normalized;
        changed = true;
      }
    }
  });

  return changed ? container.innerHTML : null;
}

export function unlinkSyncedDateBlockInHtml(html: string, syncGroupId: string): string | null {
  if (!html || !html.includes(`data-sync-group="${syncGroupId}"`)) return null;
  const container = parseHtmlContainer(html);
  const blocks = container.querySelectorAll<HTMLElement>(
    `div[data-type="date-section"][data-sync-group="${CSS.escape(syncGroupId)}"]`
  );
  if (blocks.length === 0) return null;
  blocks.forEach((el) => {
    el.removeAttribute('data-sync-group');
  });
  return container.innerHTML;
}

export function appendDateBlockToHtml(
  targetHtml: string,
  opts: {
    dateIso: string;
    title: string;
    innerHtml: string;
    syncGroupId?: string | null;
    startTime?: string | null;
    endTime?: string | null;
  }
): string {
  const container = parseHtmlContainer(targetHtml);

  // Remove a trailing empty <p></p> if the target note was completely empty
  const onlyEmptyP =
    container.childNodes.length === 1 &&
    container.firstElementChild?.tagName === 'P' &&
    !container.firstElementChild.textContent?.trim() &&
    !container.firstElementChild.querySelector('img');
  if (onlyEmptyP) {
    container.innerHTML = '';
  }

  const block = document.createElement('div');
  block.setAttribute('data-type', 'date-section');
  block.setAttribute('data-date', opts.dateIso);
  if (opts.title) {
    block.setAttribute('data-title', opts.title);
  }
  if (opts.syncGroupId) {
    block.setAttribute('data-sync-group', opts.syncGroupId);
  }
  if (opts.startTime) {
    block.setAttribute('data-start-time', opts.startTime);
  }
  if (opts.endTime) {
    block.setAttribute('data-end-time', opts.endTime);
  }
  block.className = 'giorno-date-section';
  block.innerHTML = opts.innerHtml && opts.innerHtml.trim() ? opts.innerHtml : '<p></p>';

  const trailingP = document.createElement('p');
  container.appendChild(block);
  container.appendChild(trailingP);

  return container.innerHTML;
}

export interface TrashedDateBlockMeta {
  parentNoteId: string;
  blockIndex: number;
  dateIso: string;
  title: string;
  syncGroupId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

const TRASHED_BLOCK_PREFIX = '<!--giorno-date-block:';
const TRASHED_BLOCK_SUFFIX = '-->';

export function encodeTrashedDateBlockContent(
  meta: TrashedDateBlockMeta,
  innerHtml: string
): string {
  const safeJson = JSON.stringify(meta).replace(/-->/g, '--\\u003e');
  return `${TRASHED_BLOCK_PREFIX}${safeJson}${TRASHED_BLOCK_SUFFIX}${innerHtml || ''}`;
}

export function parseTrashedDateBlockContent(
  contentHtml: string | undefined | null
): { meta: TrashedDateBlockMeta; innerHtml: string } | null {
  if (!contentHtml || !contentHtml.startsWith(TRASHED_BLOCK_PREFIX)) return null;
  const endIdx = contentHtml.indexOf(TRASHED_BLOCK_SUFFIX, TRASHED_BLOCK_PREFIX.length);
  if (endIdx === -1) return null;
  try {
    const rawJson = contentHtml.slice(TRASHED_BLOCK_PREFIX.length, endIdx);
    const meta = JSON.parse(rawJson) as TrashedDateBlockMeta;
    if (!meta || typeof meta.parentNoteId !== 'string' || typeof meta.dateIso !== 'string') {
      return null;
    }
    const innerHtml = contentHtml.slice(endIdx + TRASHED_BLOCK_SUFFIX.length);
    return { meta, innerHtml };
  } catch {
    return null;
  }
}

export function insertDateBlockAtIndexInHtml(
  targetHtml: string,
  blockIndex: number,
  opts: {
    dateIso: string;
    title: string;
    innerHtml: string;
    syncGroupId?: string | null;
    startTime?: string | null;
    endTime?: string | null;
  }
): string {
  const container = parseHtmlContainer(targetHtml);

  const block = document.createElement('div');
  block.setAttribute('data-type', 'date-section');
  block.setAttribute('data-date', opts.dateIso);
  if (opts.title) {
    block.setAttribute('data-title', opts.title);
  }
  if (opts.syncGroupId) {
    block.setAttribute('data-sync-group', opts.syncGroupId);
  }
  if (opts.startTime) {
    block.setAttribute('data-start-time', opts.startTime);
  }
  if (opts.endTime) {
    block.setAttribute('data-end-time', opts.endTime);
  }
  block.className = 'giorno-date-section';
  block.innerHTML = opts.innerHtml && opts.innerHtml.trim() ? opts.innerHtml : '<p></p>';

  const children = Array.from(container.children);
  const clampedIdx =
    Number.isFinite(blockIndex) && blockIndex >= 0
      ? Math.min(blockIndex, children.length)
      : children.length;

  if (clampedIdx < children.length) {
    container.insertBefore(block, children[clampedIdx]);
  } else {
    container.appendChild(block);
    container.appendChild(document.createElement('p'));
  }

  return container.innerHTML;
}

export interface IndexedDateBlockData {
  blockIndex: number;
  dateIso: string;
  title: string;
  innerHtml: string;
  syncGroupId: string | null;
  startTime?: string;
  endTime?: string;
}

export function extractAllDateBlocksWithIndex(
  html: string | undefined | null
): IndexedDateBlockData[] {
  if (!html || !html.includes('data-type="date-section"')) return [];
  const container = parseHtmlContainer(html);
  const blocks = container.querySelectorAll<HTMLElement>('div[data-type="date-section"]');
  const result: IndexedDateBlockData[] = [];
  blocks.forEach((el, idx) => {
    result.push({
      blockIndex: idx,
      dateIso: el.getAttribute('data-date') || '',
      title: el.getAttribute('data-title') || '',
      innerHtml: el.innerHTML,
      syncGroupId: el.getAttribute('data-sync-group') || null,
      startTime: el.getAttribute('data-start-time') || undefined,
      endTime: el.getAttribute('data-end-time') || undefined,
    });
  });
  return result;
}

export function updateDateBlockAtIndexInHtml(
  html: string,
  blockIndex: number,
  next: {
    title?: string;
    innerHtml?: string;
    syncGroupId?: string | null;
    startTime?: string | null;
    endTime?: string | null;
  }
): string | null {
  if (!html || !html.includes('data-type="date-section"')) return null;
  const container = parseHtmlContainer(html);
  const blocks = container.querySelectorAll<HTMLElement>('div[data-type="date-section"]');
  const el = blocks[blockIndex];
  if (!el) return null;

  if (next.title !== undefined) {
    if (next.title) el.setAttribute('data-title', next.title);
    else el.removeAttribute('data-title');
  }
  if (next.syncGroupId !== undefined) {
    if (next.syncGroupId) el.setAttribute('data-sync-group', next.syncGroupId);
    else el.removeAttribute('data-sync-group');
  }
  if (next.startTime !== undefined) {
    if (next.startTime) el.setAttribute('data-start-time', next.startTime);
    else el.removeAttribute('data-start-time');
  }
  if (next.endTime !== undefined) {
    if (next.endTime) el.setAttribute('data-end-time', next.endTime);
    else el.removeAttribute('data-end-time');
  }
  if (next.innerHtml !== undefined) {
    el.innerHTML = next.innerHtml.trim() ? next.innerHtml : '<p></p>';
  }

  return container.innerHTML;
}

