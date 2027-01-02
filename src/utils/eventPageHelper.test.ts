import { describe, expect, it } from 'vitest';
import { IMenu } from '../models/htmlEditorModel';
import {
  descriptionHtml,
  eventPagePath,
  eventSocialId,
  groupByYear,
  isDirectlyInSection,
  isInSection,
  isSamePath,
  isValidSection,
  menuSections,
  usedSections
} from './eventPageHelper';

describe('eventPageHelper', () => {
  it('makes a path and a social id also of an id made by hand', () => {
    expect(eventPagePath({ source: 'eventor', eventId: '57683' })).toBe('/eventmap/event/eventor/57683');
    expect(eventPagePath({ source: 'legacy', eventId: 'vår 98/1' })).toBe('/eventmap/event/legacy/v%C3%A5r%2098%2F1');
    expect(eventSocialId({ source: 'eventor', eventId: '57683' })).toBe('eventor-57683');
    expect(eventSocialId({ source: 'legacy', eventId: 'vår' })).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(eventSocialId({ source: 'legacy', eventId: 'vår' })).not.toBe(
      eventSocialId({ source: 'legacy', eventId: 'vär' })
    );
  });

  it('makes paragraphs of a plain text and keeps the HTML from the editor', () => {
    expect(descriptionHtml('')).toBe('');
    expect(descriptionHtml('Rad 1\nRad 2\n\nNytt <b>stycke</b> & 3 < 4')).toBe(
      '<p>Rad 1<br>Rad 2</p><p>Nytt <b>stycke</b> &amp; 3 &lt; 4</p>'
    );
    expect(descriptionHtml('<a href="https://x.se/?a=1&b=2">x</a><script>')).toBe(
      '<p><a href="https://x.se/?a=1&amp;b=2">x</a>&lt;script&gt;</p>'
    );
    const html = '<h2>Rubrik</h2><p>Text\n\nmer</p>';
    expect(descriptionHtml(html)).toBe(html);
  });

  it('compares paths as the web pages do', () => {
    expect(isSamePath('/Arrangemang/Övriga tävlingar', '/arrangemang/övrigatävlingar')).toBe(true);
    expect(isInSection(['/Arrangemang/Sommarserien/2026'], '/Arrangemang/Sommarserien')).toBe(true);
    expect(isInSection(['/Arrangemang/Sommarserien'], '/Arrangemang/Sommarserien')).toBe(true);
    expect(isInSection(['/Arrangemang/Sommarserien2'], '/Arrangemang/Sommarserien')).toBe(false);
    expect(isInSection([], '/Arrangemang')).toBe(false);
    expect(isInSection(undefined, '/Arrangemang')).toBe(false);
  });

  it('finds an event in each of its sections', () => {
    const menuPaths = ['/Arrangemang/Klubbmästerskap', '/Arrangemang/Närtävlingar/2026'];
    expect(isInSection(menuPaths, '/Arrangemang/Klubbmästerskap')).toBe(true);
    expect(isInSection(menuPaths, '/Arrangemang/Närtävlingar')).toBe(true);
    expect(isInSection(menuPaths, '/Arrangemang/Byakavlen')).toBe(false);
    expect(isDirectlyInSection(menuPaths, '/arrangemang/närtävlingar/2026')).toBe(true);
    expect(isDirectlyInSection(menuPaths, '/Arrangemang/Närtävlingar')).toBe(false);
    expect(usedSections([{ menuPaths }]).map(s => s.label)).toEqual([
      'Klubbmästerskap',
      'Närtävlingar',
      'Närtävlingar / 2026'
    ]);
  });

  it('only takes paths that a web page can have', () => {
    expect(isValidSection('/Arrangemang/Sommarserien/2026')).toBe(true);
    ['', '/', 'Arrangemang', '/Arrangemang/', '/Arrangemang//2026', 'https://x.se'].forEach(path =>
      expect(isValidSection(path)).toBe(false)
    );
  });

  it('gets the sections from the menu, not links and files', () => {
    const menu: IMenu = {
      menuItems: [{ linkId: 1, description: 'SOFT', menuPath: '/SOFT', level: 1 }],
      subMenus: [
        {
          menuPath: '/Arrangemang',
          description: 'Arrangemang',
          level: 1,
          subMenus: {
            menuItems: [{ pageId: 1, description: 'Byakavlen', menuPath: '/Arrangemang/Byakavlen', level: 2 }],
            subMenus: []
          }
        }
      ]
    };
    expect(menuSections(menu)).toEqual(['/Arrangemang', '/Arrangemang/Byakavlen']);
    expect(menuSections(undefined)).toEqual([]);
  });

  it('gets the sections with events, without a top level that all share', () => {
    const events = [
      { menuPaths: ['/Arrangemang/Sommarserien/2026'] },
      { menuPaths: ['/Arrangemang/Sommarserien/2025'] },
      { menuPaths: ['/arrangemang/byakavlen'] },
      { menuPaths: [] }
    ];
    expect(usedSections(events).map(s => s.label)).toEqual([
      'byakavlen',
      'Sommarserien',
      'Sommarserien / 2025',
      'Sommarserien / 2026'
    ]);
    expect(usedSections([...events, { menuPaths: ['/Arrangemang'] }]).map(s => s.path)).toContain('/Arrangemang');
  });

  it('has the latest year first and keeps the order in the year', () => {
    const events = [{ date: '2025-05-01' }, { date: '2026-05-07' }, { date: '2026-05-21' }, { date: null }];
    expect(groupByYear(events)).toEqual([
      { year: '2026', events: [{ date: '2026-05-07' }, { date: '2026-05-21' }] },
      { year: '2025', events: [{ date: '2025-05-01' }] },
      { year: '', events: [{ date: null }] }
    ]);
  });
});
