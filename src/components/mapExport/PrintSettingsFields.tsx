import { Form, Input, InputNumber, Space, Switch, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { IMapPrintSettings } from '../../models/mapExportModel';

/** The price when printing is turned on the first time */
export const DEFAULT_PRINT_PRICE = 70;

/** A valid address of the responsible, as the server checks it */
export const validPrintEmail = (email: string) =>
  email.length <= 128 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email.trim());

/** Printed when there is a price and the responsible gets the orders (the server needs both) */
export const printSettingsProblem = (value: IMapPrintSettings): 'email' | undefined =>
  value.price !== null && !validPrintEmail(value.email ?? '') ? 'email' : undefined;

interface IPrintSettingsFieldsProps {
  value: IMapPrintSettings;
  onChange: (value: IMapPrintSettings) => void;
}

/**
 * The maps printed by the club (of a package, or of the map without a course): on or off, the price per runner, the
 * days before the training it must be ordered and the responsible who gets a mail of each order
 */
const PrintSettingsFields = ({ value, onChange }: IPrintSettingsFieldsProps) => {
  const { t } = useTranslation();
  const on = value.price !== null;
  const problem = printSettingsProblem(value);
  return (
    <Space vertical size={4} style={{ width: '100%' }}>
      <Space>
        <Switch
          checked={on}
          aria-label={t('mapExport.PrintOffered')}
          onChange={checked => onChange({ ...value, price: checked ? DEFAULT_PRINT_PRICE : null })}
        />
        <Typography.Text>{t('mapExport.PrintOffered')}</Typography.Text>
      </Space>
      <Typography.Text type="secondary">{t('mapExport.PrintSettingsInfo')}</Typography.Text>
      {on ? (
        // Labels above the fields, also inside another form (no form element of its own)
        <Form layout="vertical" component={false}>
          <Space wrap size="large" align="start">
            <Form.Item label={t('mapExport.PrintPrice')} style={{ marginBottom: 0 }}>
              <InputNumber
                min={0}
                max={100000}
                precision={2}
                suffix="kr"
                value={value.price}
                style={{ width: 140 }}
                onChange={price => onChange({ ...value, price: price === null ? 0 : Number(price) })}
              />
            </Form.Item>
            <Form.Item label={t('mapExport.PrintDays')} style={{ marginBottom: 0 }}>
              <InputNumber
                min={0}
                max={90}
                precision={0}
                value={value.days}
                style={{ width: 100 }}
                onChange={days => onChange({ ...value, days: Number(days) || 0 })}
              />
            </Form.Item>
            <Form.Item
              required
              label={t('mapExport.PrintEmail')}
              validateStatus={problem ? 'error' : undefined}
              help={problem ? t('mapExport.PrintEmailMissing') : undefined}
              style={{ marginBottom: 0 }}
            >
              <Input
                type="email"
                maxLength={128}
                value={value.email ?? ''}
                style={{ width: 280 }}
                onChange={e => onChange({ ...value, email: e.target.value })}
              />
            </Form.Item>
          </Space>
        </Form>
      ) : null}
    </Space>
  );
};

export default PrintSettingsFields;
