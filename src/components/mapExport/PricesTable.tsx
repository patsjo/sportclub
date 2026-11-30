import { InputNumber, Switch, Table } from 'antd';
import { useTranslation } from 'react-i18next';
import { IMapPrice, IMapPrices, MapPaper, MapQuality, mapPapers, mapQualities } from '../../models/mapExportModel';

interface IPricesTableProps {
  value: IMapPrices;
  onChange: (prices: IMapPrices) => void;
}

interface IPriceRow {
  key: string;
  quality: MapQuality;
  paper: MapPaper;
  price: IMapPrice;
}

/** The prices per quality and paper: for sale, the base price and the price of an extra print (per page) */
const PricesTable = ({ value, onChange }: IPricesTableProps) => {
  const { t } = useTranslation();
  const rows: IPriceRow[] = mapQualities.flatMap(quality =>
    mapPapers.map(paper => ({ key: `${quality}${paper}`, quality, paper, price: value[quality][paper] }))
  );
  const change = (row: IPriceRow, price: Partial<IMapPrice>) =>
    onChange({ ...value, [row.quality]: { ...value[row.quality], [row.paper]: { ...row.price, ...price } } });

  return (
    <Table<IPriceRow>
      size="small"
      pagination={false}
      dataSource={rows}
      scroll={{ x: true }}
      style={{ maxWidth: 640 }}
      columns={[
        {
          title: t('mapExport.Quality'),
          key: 'quality',
          render: (_, row) => `${t(`mapExport.Quality${row.quality}`)} ${row.paper}`
        },
        {
          title: t('mapExport.PriceAvailable'),
          key: 'available',
          render: (_, row) => (
            <Switch size="small" checked={row.price.available} onChange={available => change(row, { available })} />
          )
        },
        {
          title: t('mapExport.PriceBase'),
          key: 'base',
          render: (_, row) => (
            <InputNumber
              min={0}
              step={5}
              suffix="kr"
              disabled={!row.price.available}
              value={row.price.base}
              style={{ width: 110 }}
              onChange={base => change(row, { base: Number(base) || 0 })}
            />
          )
        },
        {
          title: t('mapExport.PriceCopy'),
          key: 'copy',
          render: (_, row) => (
            <InputNumber
              min={0}
              step={5}
              suffix="kr"
              disabled={!row.price.available}
              value={row.price.copy}
              style={{ width: 110 }}
              onChange={copy => change(row, { copy: Number(copy) || 0 })}
            />
          )
        }
      ]}
    />
  );
};

export default PricesTable;
