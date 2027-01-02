import { Select } from 'antd';
import { observer } from 'mobx-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isDirectlyInSection, isValidSection, menuSections } from '../../utils/eventPageHelper';
import { useMobxStore } from '../../utils/mobxStore';

/** The same as in php/include/eventmap.php */
const maxPathLength = 255;

interface ISectionsSelectProps {
  /** From Form.Item, for the label */
  id?: string;
  value?: string[];
  onChange?: (value: string[]) => void;
}

/** Several sections of the web page from the menu. A new one can be typed, it is a choice when it is a valid path. */
const SectionsSelect = observer(({ id, value, onChange }: ISectionsSelectProps) => {
  const { t } = useTranslation();
  const { globalStateModel } = useMobxStore();
  const [search, setSearch] = useState('');
  const options = useMemo(() => {
    const paths = menuSections(globalStateModel.htmlEditorMenu);
    const typed = search.trim();
    const isNew =
      isValidSection(typed) &&
      typed.length <= maxPathLength &&
      !isDirectlyInSection([...paths, ...(value ?? [])], typed);
    return [...paths, ...(isNew ? [typed] : [])].map(path => ({ value: path }));
  }, [globalStateModel.htmlEditorMenu, search, value]);

  return (
    <Select<string[]>
      allowClear
      mode="multiple"
      id={id}
      value={value}
      options={options}
      showSearch={{
        onSearch: setSearch,
        filterOption: (input, option) =>
          (option?.value?.toString() ?? '').toLocaleLowerCase().includes(input.trim().toLocaleLowerCase())
      }}
      notFoundContent={t('eventPage.SectionFormat')}
      style={{ width: '100%' }}
      onChange={paths => onChange?.(paths)}
    />
  );
});

export default SectionsSelect;
