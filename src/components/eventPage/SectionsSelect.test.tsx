import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SectionsSelect from './SectionsSelect';

const menu = {
  menuItems: [
    { pageId: 1, description: 'KM', menuPath: '/Arrangemang/KM', level: 1 },
    { pageId: 2, description: 'Byakavlen', menuPath: '/Arrangemang/Byakavlen', level: 1 }
  ],
  subMenus: []
};
vi.mock('../../utils/mobxStore', () => ({ useMobxStore: () => ({ globalStateModel: { htmlEditorMenu: menu } }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('SectionsSelect', () => {
  const onChange = vi.fn();

  beforeEach(() => {
    onChange.mockClear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds a section from the menu to the one already chosen', async () => {
    render(<SectionsSelect value={['/Arrangemang/KM']} onChange={onChange} />);
    await userEvent.type(screen.getByRole('combobox'), 'bya');
    await userEvent.click(await screen.findByTitle('/Arrangemang/Byakavlen'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['/Arrangemang/KM', '/Arrangemang/Byakavlen']);
  });

  it('adds a new section when it is a valid path', async () => {
    render(<SectionsSelect value={['/Arrangemang/KM']} onChange={onChange} />);
    await userEvent.type(screen.getByRole('combobox'), '/Arrangemang/Närtävlingar/2026');
    await userEvent.click(await screen.findByTitle('/Arrangemang/Närtävlingar/2026'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['/Arrangemang/KM', '/Arrangemang/Närtävlingar/2026']);
  });

  it('tells the format when it is not a path', async () => {
    render(<SectionsSelect value={['/Arrangemang/KM']} onChange={onChange} />);
    await userEvent.type(screen.getByRole('combobox'), 'Nytt');
    expect(await screen.findByText('eventPage.SectionFormat')).toBeInTheDocument();
    expect(screen.queryByTitle('Nytt')).not.toBeInTheDocument();
  });
});
