import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Form, InputNumber, Space, Tooltip, Typography } from 'antd';
import { NamePath } from 'antd/es/form/interface';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';

/** The amounts from the age after the group before, up to and including toAge */
export interface IAgeGroup {
  toAge?: number;
  [amount: string]: number | undefined;
}

/** The group of the age (the first with age <= toAge, the groups are increasing), undefined = the others */
export const ageGroupFor = (groups: IAgeGroup[] | undefined, age: number | undefined) =>
  age == null ? undefined : (groups ?? []).find(group => group?.toAge != null && age <= group.toAge);

/** Age, the amounts and delete on one row, on a phone the age above the amounts */
const AgeItem = styled.div<{ $columns: number }>`
  display: grid;
  grid-template-columns: minmax(180px, 1fr) repeat(${({ $columns }) => $columns}, minmax(110px, 1fr)) 24px;
  gap: 4px 8px;
  align-items: center;
  margin-bottom: 8px;

  .ant-form-item {
    margin-bottom: 0;
  }

  @media (max-width: 575px) {
    grid-template-columns: repeat(${({ $columns }) => $columns}, 1fr) 24px;

    .age-label {
      grid-column: 1 / -1;
    }
  }
`;

const amountInput = <InputNumber min={0} precision={2} decimalSeparator="," suffix="kr" style={{ width: '100%' }} />;

interface IAgeGroupsFieldsProps {
  /** The name of the list, relative to an outer Form.List */
  name: string | (string | number)[];
  /** The whole path of the list, for the values */
  path: (string | number)[];
  /** The prefix of the amounts of "the others", relative the same way as name ([] at the top) */
  othersPrefix: (string | number)[];
  /** The amount fields of each row and of "the others" */
  amounts: { name: string; label: string }[];
  /** Every amount must be entered */
  required?: boolean;
}

/**
 * Age ranges with the amounts, e.g. 0–16, 17–20 and "the others". "The others" is always the last row, "all" when
 * there are no ranges.
 */
const AgeGroupsFields = ({ name, path, othersPrefix, amounts, required }: IAgeGroupsFieldsProps) => {
  const { t } = useTranslation();
  const form = Form.useFormInstance();
  const groups = Form.useWatch(path, form) as IAgeGroup[] | undefined;
  const rules = required ? [{ required: true, message: t('invoices.AmountRequired') }] : undefined;

  return (
    <>
      <AgeItem $columns={amounts.length}>
        <Typography.Text strong className="age-label">
          {t('invoices.Age')}
        </Typography.Text>
        {amounts.map(amount => (
          <Typography.Text key={amount.name} strong>
            {amount.label}
          </Typography.Text>
        ))}
        <span />
      </AgeItem>
      {/* Only the ranges in the list, "the others" is relative to the outer list (othersPrefix) */}
      <Form.List name={name}>
        {(fields, { remove }) => (
          <>
            {fields.map((field, index) => (
              <AgeItem key={field.key} $columns={amounts.length}>
                <Space size={4} className="age-label">
                  <Typography.Text style={{ whiteSpace: 'nowrap' }}>
                    {t('invoices.AgeFrom', { from: index === 0 ? 0 : (groups?.[index - 1]?.toAge ?? -1) + 1 })}
                  </Typography.Text>
                  <Form.Item
                    name={[field.name, 'toAge']}
                    dependencies={index > 0 ? [[...path, index - 1, 'toAge'] as NamePath] : undefined}
                    rules={[
                      { required: true, message: t('invoices.AgeToMissing') },
                      {
                        validator: (_, value?: number | null) => {
                          const before: number | undefined =
                            index > 0 ? form.getFieldValue([...path, index - 1, 'toAge']) : -1;
                          return value == null || before == null || value > before
                            ? Promise.resolve()
                            : Promise.reject(new Error(t('invoices.AgeToInvalid', { min: before + 1 })));
                        }
                      }
                    ]}
                  >
                    <InputNumber min={0} max={120} precision={0} style={{ width: 70 }} />
                  </Form.Item>
                  <Typography.Text>{t('invoices.AgeYearsUnit')}</Typography.Text>
                </Space>
                {amounts.map(amount => (
                  <Form.Item key={amount.name} name={[field.name, amount.name]} rules={rules}>
                    {amountInput}
                  </Form.Item>
                ))}
                <Tooltip title={t('invoices.AgeRemove')}>
                  <Button size="small" type="text" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                </Tooltip>
              </AgeItem>
            ))}
          </>
        )}
      </Form.List>
      <AgeItem $columns={amounts.length}>
        <Typography.Text className="age-label">
          {(groups?.length ?? 0) === 0
            ? t('invoices.AgeAll')
            : t('invoices.AgeOthers', { from: (groups?.[groups.length - 1]?.toAge ?? -1) + 1 })}
        </Typography.Text>
        {amounts.map(amount => (
          <Form.Item key={amount.name} name={[...othersPrefix, amount.name]} rules={rules}>
            {amountInput}
          </Form.Item>
        ))}
        <span />
      </AgeItem>
      <Button
        size="small"
        icon={<PlusOutlined />}
        style={{ marginBottom: 8 }}
        onClick={() => {
          // A new range after the last one, 4 years more
          const last = groups?.[groups.length - 1]?.toAge;
          form.setFieldValue(path, [...(groups ?? []), { toAge: last != null ? Math.min(last + 4, 120) : 16 }]);
        }}
      >
        {t('invoices.AgeAdd')}
      </Button>
    </>
  );
};

export default AgeGroupsFields;
