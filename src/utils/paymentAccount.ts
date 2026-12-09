import { message } from 'antd';
import { TFunction } from 'i18next';
import { IMobxClubModel, PaymentAccountKeys } from '../models/mobxClubModel';
import { ISessionModel } from '../models/sessionModel';
import { PostJsonData } from './api';

/**
 * Loads the account the invoices are paid to from the server (php/include/paymentAccount.php, only for somebody
 * logged in) into clubModel.invoice. It isn't in the club config, that is sent to every browser. When it fails the
 * invoices keep the account in the club config, if there is one. An administrator or the economy sees why, the others
 * get it in the console (they can't do anything about it).
 */
export const fetchPaymentAccount = async (
  clubModel: IMobxClubModel,
  sessionModel: ISessionModel,
  isCancelled: () => boolean,
  messageApi: ReturnType<typeof message.useMessage>[0],
  t: TFunction
) => {
  const url = clubModel.settings?.queryUrl;
  if (!url) return;
  try {
    const account = await PostJsonData<Partial<Record<PaymentAccountKeys, unknown>>>(
      url,
      { iKey: 'PAYMENT_ACCOUNT' },
      true,
      sessionModel.authorizationHeader,
      1
    );
    if (isCancelled()) return;
    clubModel.setPaymentAccount(account && typeof account === 'object' ? account : undefined);
  } catch (e) {
    if (isCancelled()) return;
    clubModel.setPaymentAccount();
    const fallback =
      clubModel.invoice.account || clubModel.invoice.iban || clubModel.invoice.swishNumber
        ? t('invoice.PaymentAccountFromConfig')
        : t('invoice.PaymentAccountNone');
    const text = t('invoice.PaymentAccountFailed', {
      url,
      error: (e as { message?: string })?.message ?? String(e),
      fallback
    });
    if (sessionModel.isAdmin || sessionModel.isEconomy) messageApi.warning(text, 10);
    else console.warn(text);
  }
};
