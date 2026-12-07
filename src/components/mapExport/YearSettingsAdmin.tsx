import { Form, Input, InputNumber, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { IMapPrices, IMapYearSettings, mapExportNewMinPercent } from '../../models/mapExportModel';
import PricesTable from './PricesTable';

interface IYearSettingsAdminProps {
  /** club: the club in the copyright (first on the tab), breakYear: the break year and the prices of the older maps */
  part: 'club' | 'breakYear';
  value: IMapYearSettings;
  /** The club in the copyright when none is given */
  defaultClubName: string;
  /** The prices of the map, what is sold */
  prices: IMapPrices;
  onChange: (settings: IMapYearSettings) => void;
}

/**
 * The club in the copyright, the break year and the prices of the older maps, saved with the prices of the map (the
 * Save button of the tab Prices)
 */
const YearSettingsAdmin = ({ part, value, defaultClubName, prices, onChange }: IYearSettingsAdminProps) => {
  const { t } = useTranslation();
  const club = value.clubName.trim() || defaultClubName;

  if (part === 'club')
    return (
      <Form layout="vertical" style={{ maxWidth: 640 }}>
        <Form.Item
          label={t('mapExport.CopyrightClub')}
          extra={t('mapExport.CopyrightClubInfo', { club: club || '…' })}
          style={{ marginBottom: 8 }}
        >
          <Input
            value={value.clubName}
            maxLength={64}
            placeholder={defaultClubName}
            onChange={e => onChange({ ...value, clubName: e.target.value })}
          />
        </Form.Item>
      </Form>
    );

  return (
    <>
      <Typography.Title level={5} style={{ marginTop: 16, marginBottom: 0 }}>
        {t('mapExport.BreakYear')}
      </Typography.Title>
      <Form layout="vertical" style={{ maxWidth: 640 }}>
        <Form.Item extra={t('mapExport.BreakYearInfo', { percent: mapExportNewMinPercent })}>
          <InputNumber
            aria-label={t('mapExport.BreakYear')}
            min={1900}
            max={2100}
            value={value.breakYear}
            style={{ width: 120 }}
            onChange={breakYear => onChange({ ...value, breakYear: breakYear === null ? null : Number(breakYear) })}
          />
        </Form.Item>
        {value.breakYear ? (
          <Form.Item label={t('mapExport.OldPrices', { year: value.breakYear })} extra={t('mapExport.OldPricesInfo')}>
            <PricesTable
              value={value.oldPrices}
              soldAs={prices}
              onChange={oldPrices => onChange({ ...value, oldPrices })}
            />
          </Form.Item>
        ) : null}
      </Form>
    </>
  );
};

export default YearSettingsAdmin;
