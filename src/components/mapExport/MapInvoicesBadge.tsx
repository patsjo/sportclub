import { observer } from 'mobx-react';
import { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useMobxStore } from '../../utils/mobxStore';
import AlertBadge, { AlertLevel, IAlert } from '../badges/AlertBadge';
import { invoicesBadgeStatus, InvoicesBadgeStatus } from '../invoices/InvoicesBadge';

const statusLevel: Record<InvoicesBadgeStatus, AlertLevel> = { overdue: 'error', dueSoon: 'warning', unpaid: 'info' };

/** The maps ordered with an invoice that aren't paid, for an administrator, undefined when there are none (call it in an observer) */
export const useMapInvoicesAlert = (): IAlert | undefined => {
  const { t } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const count = sessionModel.unpaidMapInvoices;
  // Handled in the administration of the map shop
  if (!clubModel.mapExport || !sessionModel.isAdmin || count <= 0) return undefined;
  return {
    count,
    // Red when the first due date has passed
    level: statusLevel[invoicesBadgeStatus(0, sessionModel.firstMapInvoiceDueDate)],
    title: t('mapExport.UnpaidMapInvoices', { count })
  };
};

interface IMapInvoicesBadgeProps {
  /** The badge is put up to the right of the children, an icon or a text */
  children: ReactNode;
  offset?: [number, number];
  size?: 'default' | 'small';
}

/** The number of unpaid map invoices, only the children when there are none */
const MapInvoicesBadge = observer(({ children, offset, size }: IMapInvoicesBadgeProps) => (
  <AlertBadge alert={useMapInvoicesAlert()} offset={offset} size={size}>
    {children}
  </AlertBadge>
));

export default MapInvoicesBadge;
