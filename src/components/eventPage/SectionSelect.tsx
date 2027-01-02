import { AutoComplete } from 'antd';
import { observer } from 'mobx-react';
import { useMemo } from 'react';
import { menuSections } from '../../utils/eventPageHelper';
import { useMobxStore } from '../../utils/mobxStore';

interface ISectionSelectProps {
  /** From Form.Item, for the label */
  id?: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
}

/** One section of the web page from the menu, a new one can be typed. SectionsSelect is for several. */
const SectionSelect = observer(({ id, value, onChange, placeholder, style }: ISectionSelectProps) => {
  const { globalStateModel } = useMobxStore();
  const options = useMemo(
    () => menuSections(globalStateModel.htmlEditorMenu).map(path => ({ value: path })),
    [globalStateModel.htmlEditorMenu]
  );

  return (
    <AutoComplete
      allowClear
      id={id}
      value={value}
      options={options}
      showSearch={{
        filterOption: (input, option) =>
          (option?.value ?? '').toLocaleLowerCase().includes(input.trim().toLocaleLowerCase())
      }}
      placeholder={placeholder}
      style={{ width: '100%', ...style }}
      onChange={newValue => onChange?.(newValue ?? '')}
    />
  );
});

export default SectionSelect;
