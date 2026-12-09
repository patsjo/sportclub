import { describe, expect, it } from 'vitest';
import clubJson from './clubs/okorion';
import { MobxClubModel } from './mobxClubModel';

describe('setPaymentAccount', () => {
  it('puts the account from the server over the club config, and back when logged out', () => {
    const clubModel = new MobxClubModel({
      ...clubJson,
      invoice: { ...clubJson.invoice, account: '1-1', bic: 'CONFIG' }
    });
    clubModel.setPaymentAccount({
      account: ' 916-0219 ',
      accountType: 'Bankgiro',
      bic: '',
      swishNumber: 7,
      iban: 'SE43'
    });
    expect(clubModel.invoice.account).toBe('916-0219');
    expect(clubModel.invoice.accountType).toBe('Bankgiro');
    // Empty or not a string: the club config
    expect(clubModel.invoice.bic).toBe('CONFIG');
    expect(clubModel.invoice.swishNumber).toBeUndefined();
    expect(clubModel.invoice.iban).toBe('SE43');
    expect(clubModel.invoice.daysToDueDate).toBe(clubJson.invoice?.daysToDueDate);

    clubModel.setPaymentAccount();
    expect(clubModel.invoice.account).toBe('1-1');
    expect(clubModel.invoice.iban).toBeUndefined();
  });

  it('ignores an unknown account type', () => {
    const clubModel = new MobxClubModel(clubJson);
    clubModel.setPaymentAccount({ accountType: 'Bank' });
    expect(clubModel.invoice.accountType).toBeUndefined();
  });
});
