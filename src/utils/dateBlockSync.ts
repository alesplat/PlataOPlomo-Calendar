export interface EmbeddedDateBlockData {
  syncGroupId: string;
  dateIso: string;
  title: string;
  innerHtml: string;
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
    });
  });
  return result;
}

export function updateSyncedDateBlockInHtml(
  html: string,
  syncGroupId: string,
  next: { title?: string; innerHtml?: string }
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
  block.className = 'giorno-date-section';
  block.innerHTML = opts.innerHtml && opts.innerHtml.trim() ? opts.innerHtml : '<p></p>';

  const trailingP = document.createElement('p');
  container.appendChild(block);
  container.appendChild(trailingP);

  return container.innerHTML;
}
