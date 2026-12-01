import { format, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import type { Note, Section } from '../types';

function sanitizeFilename(name: string): string {
  return (name || 'nota')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'nota';
}

function triggerDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const lines: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'ul' && el.getAttribute('data-type') === 'taskList') {
      Array.from(el.children).forEach((li) => {
        const checked = li.getAttribute('data-checked') === 'true';
        const text = (li.textContent || '').trim();
        if (text) lines.push(`${checked ? '[x]' : '[ ]'} ${text}`);
      });
      lines.push('');
      return '';
    }

    if (tag === 'ul') {
      Array.from(el.children).forEach((li) => {
        const text = (li.textContent || '').trim();
        if (text) lines.push(`- ${text}`);
      });
      lines.push('');
      return '';
    }

    if (tag === 'p' || tag === 'div' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const text = (el.textContent || '').trim();
      lines.push(text);
      return '';
    }

    if (tag === 'br') {
      lines.push('');
      return '';
    }

    Array.from(el.childNodes).forEach((child) => walk(child));
    return '';
  };

  Array.from(doc.body.childNodes).forEach((child) => walk(child));
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const lines: string[] = [];

  const inlineMd = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(inlineMd).join('');
    if (tag === 'strong' || tag === 'b') return `**${inner}**`;
    if (tag === 'em' || tag === 'i') return `*${inner}*`;
    if (tag === 's' || tag === 'del' || tag === 'strike') return `~~${inner}~~`;
    if (tag === 'u') return `<u>${inner}</u>`;
    if (tag === 'br') return '  \n';
    return inner;
  };

  Array.from(doc.body.childNodes).forEach((node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      const t = (node.textContent || '').trim();
      if (t) lines.push(t);
      return;
    }
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'ul' && el.getAttribute('data-type') === 'taskList') {
      Array.from(el.children).forEach((li) => {
        const checked = li.getAttribute('data-checked') === 'true';
        const div = li.querySelector('div') || li;
        const text = Array.from(div.childNodes).map(inlineMd).join('').trim();
        if (text) lines.push(`- [${checked ? 'x' : ' '}] ${text}`);
      });
      lines.push('');
    } else if (tag === 'ul') {
      Array.from(el.children).forEach((li) => {
        const text = Array.from(li.childNodes).map(inlineMd).join('').trim();
        if (text) lines.push(`- ${text}`);
      });
      lines.push('');
    } else {
      const text = inlineMd(el).trim();
      if (text) {
        lines.push(text);
        lines.push('');
      }
    }
  });

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function exportSingleNoteTxt(note: Note, section: Section): void {
  const dateLabel = format(parseISO(note.dateIso), 'EEEE d MMMM yyyy', { locale: it });
  const headerLines = [
    `Titolo: ${note.title.trim() || 'Nota senza titolo'}`,
    `Sezione: ${section.name}`,
    `Data: ${dateLabel}`,
  ];
  if (note.linkedEvent) {
    const prov = note.linkedEvent.provider === 'google' ? 'Google Calendar' : 'Microsoft Teams';
    headerLines.push(
      `Evento: ${note.linkedEvent.title} (${prov}, ${note.linkedEvent.startTime}–${note.linkedEvent.endTime})`
    );
  }
  const body = htmlToPlainText(note.contentHtml);
  const full = `${headerLines.join('\n')}\n${'-'.repeat(48)}\n\n${body}\n`;
  const fname = `${note.dateIso}_${sanitizeFilename(note.title || 'nota')}.txt`;
  triggerDownload(fname, full, 'text/plain;charset=utf-8');
}

export function exportSectionMarkdown(section: Section, notes: Note[]): void {
  const sorted = [...notes]
    .filter((n) => !n.deleted)
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso) || b.updatedAt.localeCompare(a.updatedAt));

  const chunks: string[] = [
    `# ${section.name}`,
    `_Esportato da Giorno il ${format(new Date(), 'd MMMM yyyy, HH:mm', { locale: it })} · ${sorted.length} note_`,
    '',
  ];

  for (const n of sorted) {
    const dateLabel = format(parseISO(n.dateIso), 'EEEE d MMMM yyyy', { locale: it });
    chunks.push(`---`);
    chunks.push(`## ${n.title.trim() || 'Nota senza titolo'}`);
    chunks.push(`**Data:** ${dateLabel}`);
    if (n.linkedEvent) {
      const prov = n.linkedEvent.provider === 'google' ? 'Google Calendar' : 'Microsoft Teams';
      chunks.push(
        `**Evento:** ${n.linkedEvent.title} (${prov}, ${n.linkedEvent.startTime}–${n.linkedEvent.endTime})`
      );
    }
    chunks.push('');
    chunks.push(htmlToMarkdown(n.contentHtml) || '_(Nota vuota)_');
    chunks.push('');
  }

  const fname = `${sanitizeFilename(section.name)}_${format(new Date(), 'yyyy-MM-dd')}.md`;
  triggerDownload(fname, chunks.join('\n'), 'text/markdown;charset=utf-8');
}

export function exportSectionTxt(section: Section, notes: Note[]): void {
  const sorted = [...notes]
    .filter((n) => !n.deleted)
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso) || b.updatedAt.localeCompare(a.updatedAt));

  const chunks: string[] = [
    `SEZIONE: ${section.name.toUpperCase()}`,
    `Esportato il ${format(new Date(), 'd MMMM yyyy, HH:mm', { locale: it })} (${sorted.length} note)`,
    '='.repeat(60),
    '',
  ];

  for (const n of sorted) {
    const dateLabel = format(parseISO(n.dateIso), 'EEEE d MMMM yyyy', { locale: it });
    chunks.push(`[${dateLabel}] ${n.title.trim() || 'Nota senza titolo'}`);
    if (n.linkedEvent) {
      const prov = n.linkedEvent.provider === 'google' ? 'Google Calendar' : 'Microsoft Teams';
      chunks.push(`Evento: ${n.linkedEvent.title} (${prov}, ${n.linkedEvent.startTime}–${n.linkedEvent.endTime})`);
    }
    chunks.push('-'.repeat(48));
    chunks.push(htmlToPlainText(n.contentHtml) || '(Nota vuota)');
    chunks.push('');
    chunks.push('');
  }

  const fname = `${sanitizeFilename(section.name)}_${format(new Date(), 'yyyy-MM-dd')}.txt`;
  triggerDownload(fname, chunks.join('\n'), 'text/plain;charset=utf-8');
}
