import { Tag, Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import { IMapAdminOrder } from '../../models/mapExportModel';

/** A purchase printed by the club: the date, and who fetches the maps with the message in the tooltip */
const PrintOrderTag = ({ order }: { order: IMapAdminOrder }) => {
  const { t } = useTranslation();
  if (order.delivery !== 'PRINT') return null;
  const contact = [order.printName, order.printPhone, order.printMessage].filter(text => text).join(' · ');
  return (
    <Tooltip
      title={
        <>
          {contact}
          {order.printMailSentDate ? null : <div>{t('mapExport.PrintMailNotSent')}</div>}
        </>
      }
    >
      <Tag color={order.printMailSentDate ? 'purple' : 'orange'}>
        {t('mapExport.PrintTag', { date: order.printDate })}
      </Tag>
    </Tooltip>
  );
};

export default PrintOrderTag;
