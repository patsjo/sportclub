import { DeleteOutlined, PlusOutlined, UndoOutlined, WarningOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  message,
  Progress,
  Row,
  Space,
  Steps,
  Table,
  TableProps,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import dayjs from 'dayjs';
import { observer } from 'mobx-react';
import { Key, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  ICreateInvoiceRecipient,
  ICreateInvoicesRequest,
  IInvoiceRecipientsResponse,
  hasNameWithoutBraces,
  IInvoiceRow,
  InvoiceBatchType,
  invoiceMessage,
  SWISH_MESSAGE_MAX_LENGTH
} from '../../models/invoiceModel';
import { PostJsonData } from '../../utils/api';
import { dateFormat } from '../../utils/formHelper';
import { useMobxStore } from '../../utils/mobxStore';
import { mobileMediaQuery } from '../../utils/useIsMobile';
import FormItem from '../formItems/FormItem';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import AgeGroupsFields, { ageGroupFor, IAgeGroup } from './AgeGroupsFields';
import { errorText, formatMoney } from './invoiceHelper';

interface ICreateInvoiceForm {
  title: string;
  messageTemplate: string;
  dueDate: dayjs.Dayjs;
  invoiceFee: number;
  /** The invoice to the whole family, the same for all ages */
  amountFamily?: number;
  /** The age groups before "the others", up to and including toAge (increasing) */
  ageGroups?: IAgeGroup[];
  /** The others (or all without age groups): a competitor in a family, when the family is selected too */
  amountFamilyMember?: number;
  /** The others (or all): a user without family, or a competitor without the family selected */
  amountUser?: number;
  services?: IExtraService[];
}

/** An extra service, e.g. a license, included for the recipients checked in the last step */
interface IExtraService {
  id: string;
  name?: string;
  /** The others (all without age groups), and a family */
  amount?: number;
  ageGroups?: IAgeGroup[];
}
/** Changed in the last step, undefined = the default (null amount = cleared, it must be entered) */
interface IRecipientChange {
  amount?: number | null;
  message?: string;
}

interface IRecipientRow {
  key: string;
  type: 'USER' | 'COMPETITOR' | 'FAMILY';
  name: string;
  /** Family members, or the email of the user */
  info?: string;
  /** A family without users, nobody sees the invoice */
  noLinkedUser?: boolean;
  /** Fixed amount (event fees) */
  amount?: number;
  children?: IRecipientRow[];
  userId?: number;
  competitorId?: number;
  familyId?: number;
  /** The family of a competitor */
  parentKey?: string;
  /** YYYY-MM-DD, of the linked competitor for a user */
  birthday?: string | null;
}

/** The steps and the buttons above the list stay when the dialog body scrolls */
const StickyTop = styled.div`
  position: sticky;
  top: 0;
  z-index: 3;
  background: #fff;
`;

/** Name, message, amount and reset on one row, on a phone the name above the inputs. The dialog body scrolls. */
const AdjustList = styled.div`
  border-top: 1px solid #f0f0f0;
`;

const AdjustItem = styled.div`
  display: grid;
  grid-template-columns: minmax(160px, 1fr) minmax(200px, 1.4fr) 140px 24px;
  gap: 4px 8px;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px solid #f0f0f0;

  .adjust-services {
    grid-column: 2 / -1;
  }

  @media (max-width: 767px) {
    grid-template-columns: 1fr 120px 24px;

    .adjust-services {
      grid-column: 1 / -1;
    }

    .adjust-name {
      grid-column: 1 / -1;
    }

    &.adjust-header {
      display: none;
    }
  }
`;

/** A box for each extra service in the first step */
const ServiceBox = styled.div`
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 8px;
  margin-bottom: 8px;
`;

/**
 * The default 100px from the top (antd), and as much below. A phone keeps the margins of ScrollBodyModal (index.css
 * puts it 8px from the top).
 */
const CreateModal = styled(ScrollBodyModal)`
  &&&& .ant-modal-container {
    max-height: calc(100vh - 200px);
    max-height: calc(100dvh - 200px);
  }
  ${mobileMediaQuery} {
    &&&& .ant-modal-container {
      max-height: calc(100vh - 32px);
      max-height: calc(100dvh - 32px);
    }
  }
`;

export interface IEventFeesPreset {
  title: string;
  messageTemplate: string;
  dueDate: dayjs.Dayjs;
  periodFrom: string;
  periodTo: string;
  /** The period doesn't start the day after the last invoiced period (overlap or gap) */
  periodWarning?: string;
  /** Competitors without family, and families, with the fees */
  recipients: ICreateInvoiceRecipient[];
  /** The specification of the selected recipients (loaded from the results when the invoices are created) */
  loadRows: (
    recipients: ICreateInvoiceRecipient[],
    onProgress: (processed: number, total: number, text?: string) => void
  ) => Promise<Map<string, IInvoiceRow[]>>;
}

interface ICreateInvoiceModalProps {
  batchType: InvoiceBatchType;
  /** Only for event fees */
  eventFees?: IEventFeesPreset;
  onClose: (created: boolean) => void;
}

const CreateInvoiceModal = observer(({ batchType, eventFees, onClose }: ICreateInvoiceModalProps) => {
  const { t } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const invoicesUrl = clubModel.invoice.url;
  const [form] = Form.useForm<ICreateInvoiceForm>();
  const messageTemplate = Form.useWatch('messageTemplate', form) ?? '';
  const amountFamily = Form.useWatch('amountFamily', form) ?? undefined;
  const amountFamilyMember = Form.useWatch('amountFamilyMember', form) ?? undefined;
  const amountUser = Form.useWatch('amountUser', form) ?? undefined;
  const ageGroups = Form.useWatch('ageGroups', form);
  const dueDate = Form.useWatch('dueDate', form);
  const servicesValue = Form.useWatch('services', form);
  // Only the services with an id (added with the button)
  const services = useMemo(() => (servicesValue ?? []).filter(s => !!s?.id), [servicesValue]);
  /** The ids of the extra services checked for each recipient (key) in the last step */
  const [included, setIncluded] = useState<Record<string, string[]>>({});
  const invoiceFee = Form.useWatch('invoiceFee', form) ?? 0;
  // 0 the defaults, 1 the recipients, 2 the amount and the message of each recipient
  const [step, setStep] = useState(0);
  const [changes, setChanges] = useState<Record<string, IRecipientChange>>({});
  const [adjustSearch, setAdjustSearch] = useState('');
  const [recipientsData, setRecipientsData] = useState<IInvoiceRecipientsResponse>();
  const [loadError, setLoadError] = useState<string>();
  const [selectedKeys, setSelectedKeys] = useState<Key[]>(
    eventFees?.recipients.filter(r => r.amount > 0).map(r => r.key) ?? []
  );
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Key[]>([]);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number; text?: string }>();
  const isEventFees = batchType === 'EVENT_FEES';
  // The height of the fixed top, the header of the table of the recipients stays below it
  // (a state, not a ref: the dialog renders its content after the first effects)
  const [topElement, setTopElement] = useState<HTMLDivElement | null>(null);
  const [topHeight, setTopHeight] = useState(0);

  useLayoutEffect(() => {
    const element = topElement;
    if (!element) return;
    setTopHeight(element.offsetHeight);
    const observer = new ResizeObserver(() => setTopHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [topElement]);

  useEffect(() => {
    if (isEventFees || !invoicesUrl) return;
    PostJsonData<IInvoiceRecipientsResponse>(
      invoicesUrl,
      { iType: 'RECIPIENTS' },
      true,
      sessionModel.authorizationHeader
    )
      .then(response => setRecipientsData(response))
      .catch(e => setLoadError(errorText(e)));
  }, [invoicesUrl, isEventFees, sessionModel.authorizationHeader]);

  // Families with their competitors (also when no user is linked), then the users without family
  const allRows = useMemo((): IRecipientRow[] => {
    if (isEventFees)
      return (
        eventFees?.recipients.map(r => ({
          key: r.key,
          type: r.familyId ? 'FAMILY' : r.competitorId ? 'COMPETITOR' : 'USER',
          name: r.name,
          amount: r.amount,
          userId: r.userId,
          competitorId: r.competitorId,
          familyId: r.familyId
        })) ?? []
      );
    if (!recipientsData) return [];
    const userRow = (u: IInvoiceRecipientsResponse['users'][number]): IRecipientRow => ({
      key: `U${u.userId}`,
      type: 'USER',
      name: u.name,
      info: u.email ?? undefined,
      userId: u.userId,
      birthday: u.birthday
    });
    return [
      ...recipientsData.families.map((f): IRecipientRow => {
        const competitors = (recipientsData.familyCompetitors ?? []).filter(c => c.familyId === f.familyId);
        // The users linked to the competitor, from the users (they have the competitor id)
        const linkedUsers = (competitorId: number) => recipientsData.users.filter(u => u.competitorId === competitorId);
        return {
          key: `F${f.familyId}`,
          type: 'FAMILY',
          name: f.familyName,
          info: f.members,
          noLinkedUser: !recipientsData.users.some(u => u.familyId === f.familyId),
          familyId: f.familyId,
          // An invoice to a competitor is seen by the whole family, also the users linked to the other competitors
          children:
            competitors.length > 0
              ? competitors.map((c): IRecipientRow => ({
                  key: `C${c.competitorId}`,
                  type: 'COMPETITOR',
                  name: c.name,
                  // The email of the linked user, the name only when it isn't the same as the competitor
                  info:
                    linkedUsers(c.competitorId)
                      .map(u =>
                        [u.name.trim().toLowerCase() !== c.name.trim().toLowerCase() ? u.name : '', u.email ?? '']
                          .filter(text => !!text)
                          .join(' ')
                      )
                      .filter(text => !!text)
                      .join(', ') || undefined,
                  competitorId: c.competitorId,
                  parentKey: `F${f.familyId}`,
                  birthday: c.birthday
                }))
              : undefined
        };
      }),
      ...recipientsData.users.filter(u => !u.familyId).map(userRow)
    ];
  }, [eventFees, isEventFees, recipientsData]);

  const flatRows = useMemo(() => allRows.flatMap(row => [row, ...(row.children ?? [])]), [allRows]);

  const shownRows = useMemo(() => {
    const text = search.trim().toLowerCase();
    if (!text) return allRows;
    const matches = (row: IRecipientRow) =>
      row.name.toLowerCase().includes(text) || (row.info ?? '').toLowerCase().includes(text);
    return allRows.flatMap((row): IRecipientRow[] => {
      const children = row.children?.filter(matches);
      return matches(row) || (children && children.length > 0)
        ? [{ ...row, children: matches(row) ? row.children : children }]
        : [];
    });
  }, [allRows, search]);

  /** The age the member turns the year of the due date, undefined = no birthday (one of "the others") */
  const ageOf = useCallback(
    (row: IRecipientRow) =>
      row.type !== 'FAMILY' && row.birthday && dueDate
        ? dueDate.year() - Number(row.birthday.substring(0, 4))
        : undefined,
    [dueDate]
  );

  /** The first age group the age is in, undefined = the others */
  const ageGroupOf = useCallback((row: IRecipientRow) => ageGroupFor(ageGroups, ageOf(row)), [ageGroups, ageOf]);

  /**
   * The amount from the first step (the fee of the competitor for event fees), undefined = not entered. A member in a
   * family gets the amount of a member in a family only when the family is selected too, otherwise of a single member.
   * The members by the age group, the family the same for all ages.
   */
  const defaultAmountOf = useCallback(
    (row: IRecipientRow) => {
      if (row.amount != null) return row.amount;
      if (row.type === 'FAMILY') return amountFamily ?? undefined;
      const inFamily = row.type === 'COMPETITOR' && !!row.parentKey && selectedKeys.includes(row.parentKey);
      const group = ageGroupOf(row);
      return (
        (group
          ? inFamily
            ? group.amountFamilyMember
            : group.amountUser
          : inFamily
            ? amountFamilyMember
            : amountUser) ?? undefined
      );
    },
    [ageGroupOf, amountFamily, amountFamilyMember, amountUser, selectedKeys]
  );

  /** Changed in the last step or the default, undefined = must be entered */
  const amountOf = useCallback(
    (row: IRecipientRow): number | undefined => {
      const changed = changes[row.key]?.amount;
      return changed === undefined ? defaultAmountOf(row) : (changed ?? undefined);
    },
    [changes, defaultAmountOf]
  );

  /** The price of the service for the recipient, by the age (a family the price of the others) */
  const servicePriceOf = useCallback(
    (service: IExtraService, row: IRecipientRow) => {
      const group = row.type === 'FAMILY' ? undefined : ageGroupFor(service.ageGroups, ageOf(row));
      return (group ? group.amount : service.amount) ?? 0;
    },
    [ageOf]
  );

  const servicesOf = useCallback(
    (row: IRecipientRow) => services.filter(service => included[row.key]?.includes(service.id)),
    [included, services]
  );

  /** The amount with the checked extra services, undefined = the amount must be entered */
  const totalOf = useCallback(
    (row: IRecipientRow): number | undefined => {
      const amount = amountOf(row);
      return amount == null
        ? undefined
        : servicesOf(row).reduce((sum, service) => sum + servicePriceOf(service, row), amount);
    },
    [amountOf, servicePriceOf, servicesOf]
  );

  const setIncludedFor = (keys: string[], serviceId: string, include: boolean) =>
    setIncluded(old => {
      const all = { ...old };
      keys.forEach(key => {
        const ids = (all[key] ?? []).filter(id => id !== serviceId);
        all[key] = include ? [...ids, serviceId] : ids;
      });
      return all;
    });

  const defaultMessageOf = useCallback(
    (row: IRecipientRow) => invoiceMessage(messageTemplate, row.name),
    [messageTemplate]
  );
  const messageOf = useCallback(
    (row: IRecipientRow) => changes[row.key]?.message ?? defaultMessageOf(row),
    [changes, defaultMessageOf]
  );

  /** A changed value that is the same as the default is not a change */
  const setChange = (row: IRecipientRow, change: IRecipientChange) =>
    setChanges(old => {
      const next: IRecipientChange = { ...old[row.key], ...change };
      if (next.amount !== undefined && next.amount === defaultAmountOf(row)) delete next.amount;
      if (next.message !== undefined && next.message === defaultMessageOf(row)) delete next.message;
      const all = { ...old };
      if (next.amount === undefined && next.message === undefined) delete all[row.key];
      else all[row.key] = next;
      return all;
    });

  const selectedRows = useMemo(() => flatRows.filter(row => selectedKeys.includes(row.key)), [flatRows, selectedKeys]);
  const totalSum = selectedRows.reduce((sum, row) => sum + (totalOf(row) ?? 0) + invoiceFee, 0);
  const missingAmount = selectedRows.filter(row => amountOf(row) == null);
  const missingMessage = selectedRows.filter(row => !messageOf(row).trim());
  const changedRows = selectedRows.filter(row => !!changes[row.key]);
  const longestMessage = useMemo(
    () =>
      selectedRows
        .map(row => ({ name: row.name, length: messageOf(row).length }))
        .sort((a, b) => b.length - a.length)[0],
    [messageOf, selectedRows]
  );

  const adjustRows = useMemo(() => {
    const text = adjustSearch.trim().toLowerCase();
    return text
      ? selectedRows.filter(row => row.name.toLowerCase().includes(text) || messageOf(row).toLowerCase().includes(text))
      : selectedRows;
  }, [adjustSearch, messageOf, selectedRows]);

  /** To the next step when the defaults are filled in and some recipient is selected */
  const onNext = useCallback(async () => {
    if (step === 0) {
      try {
        await form.validateFields();
      } catch {
        return;
      }
    }
    if (step === 1 && selectedRows.length === 0) {
      message.error(t('invoices.NoRecipients'));
      return;
    }
    setStep(old => Math.min(old + 1, 2));
  }, [form, selectedRows.length, step, t]);

  const selectKeys = (keys: Key[], add: boolean) =>
    setSelectedKeys(old => (add ? [...new Set([...old, ...keys])] : old.filter(key => !keys.includes(key))));
  const familyKeys = flatRows.filter(r => r.type === 'FAMILY').map(r => r.key);
  const userKeys = flatRows.filter(r => r.type !== 'FAMILY').map(r => r.key);
  const usersWithoutFamilyKeys = allRows.filter(r => r.type !== 'FAMILY').map(r => r.key);

  const onOk = useCallback(async () => {
    if (!invoicesUrl) return;
    const values = await form.validateFields();
    if (selectedRows.length === 0) {
      message.error(t('invoices.NoRecipients'));
      return;
    }
    if (missingAmount.length > 0 || missingMessage.length > 0) {
      message.error(
        missingAmount.length > 0
          ? t('invoices.AmountMissing', { count: missingAmount.length })
          : t('invoices.MessageMissing', { count: missingMessage.length })
      );
      return;
    }
    setSaving(true);
    try {
      const recipients: ICreateInvoiceRecipient[] = selectedRows.map(row => ({
        key: row.key,
        userId: row.userId,
        competitorId: row.competitorId,
        familyId: row.familyId,
        name: row.name,
        amount: totalOf(row) ?? 0,
        // Only a changed message, otherwise the server makes it from the template
        message: changes[row.key]?.message !== undefined ? messageOf(row) : undefined,
        // The extra services in the specification, after the amount of the invoice
        rows:
          servicesOf(row).length > 0
            ? [
                ...((amountOf(row) ?? 0) > 0
                  ? [
                      {
                        description: values.title,
                        numberOf: 1,
                        totalFee: amountOf(row) ?? 0,
                        amount: amountOf(row) ?? 0
                      }
                    ]
                  : []),
                ...servicesOf(row).map(service => ({
                  description: service.name ?? '',
                  numberOf: 1,
                  totalFee: servicePriceOf(service, row),
                  amount: servicePriceOf(service, row)
                }))
              ]
            : undefined
      }));
      if (eventFees) {
        setProgress({ processed: 0, total: recipients.length });
        const rows = await eventFees.loadRows(
          eventFees.recipients.filter(r => selectedKeys.includes(r.key)),
          (processed, total, text) => setProgress({ processed, total, text })
        );
        recipients.forEach(recipient => (recipient.rows = rows.get(recipient.key)));
      }
      const request: ICreateInvoicesRequest = {
        iType: 'CREATE',
        batchType,
        title: values.title,
        messageTemplate: values.messageTemplate,
        dueDate: values.dueDate.format(dateFormat),
        invoiceFee: values.invoiceFee ?? 0,
        periodFrom: eventFees?.periodFrom,
        periodTo: eventFees?.periodTo,
        recipients: recipients.map(r => ({
          userId: r.userId,
          competitorId: r.competitorId,
          familyId: r.familyId,
          amount: r.amount,
          message: r.message,
          rows: r.rows
        }))
      };
      const response = await PostJsonData<{ numberOfInvoices: number }>(
        invoicesUrl,
        request,
        true,
        sessionModel.authorizationHeader,
        1
      );
      message.success(t('invoices.CreatedInvoices', { count: response?.numberOfInvoices ?? recipients.length }));
      onClose(true);
    } catch (e) {
      message.error(errorText(e));
    }
    setSaving(false);
    setProgress(undefined);
  }, [
    amountOf,
    batchType,
    changes,
    servicePriceOf,
    servicesOf,
    totalOf,
    eventFees,
    form,
    invoicesUrl,
    messageOf,
    missingAmount.length,
    missingMessage.length,
    onClose,
    selectedKeys,
    selectedRows,
    sessionModel.authorizationHeader,
    t
  ]);

  const nameCell = (row: IRecipientRow) => (
    <>
      {row.type === 'FAMILY' ? <Tag color="purple">{t('invoices.Family')}</Tag> : null}
      {row.name}
      {!isEventFees && ageOf(row) != null ? (
        <Typography.Text type="secondary" style={{ marginLeft: 6 }}>
          {t('invoices.AgeYears', { age: ageOf(row) })}
        </Typography.Text>
      ) : null}
      {row.noLinkedUser ? (
        <Tooltip title={t('invoices.NoLinkedUser')}>
          <WarningOutlined style={{ color: '#faad14', marginLeft: 6 }} />
        </Tooltip>
      ) : null}
      {row.info ? (
        row.type === 'FAMILY' ? (
          <>
            <br />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {row.info}
            </Typography.Text>
          </>
        ) : (
          // A person on one line, the email after the name
          <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
            {row.info}
          </Typography.Text>
        )
      ) : null}
    </>
  );

  /** The amount, a line when it is missing (entered in the last step) */
  const moneyText = (amount: number | undefined) => (amount == null ? '–' : formatMoney(amount));

  const columns: TableProps<IRecipientRow>['columns'] = [
    {
      title: t('invoices.Recipient'),
      dataIndex: 'name',
      key: 'name',
      render: (_, row) => nameCell(row)
    },
    {
      title: t('invoices.Amount'),
      key: 'amount',
      align: 'right',
      className: 'table-cell-nowrap',
      render: (_, row) => {
        // A collapsed family shows the total of the family and its selected members, expanded each one by itself
        if (!row.children || expandedKeys.includes(row.key)) return moneyText(totalOf(row));
        const selectedChildren = row.children.filter(child => selectedKeys.includes(child.key));
        const familySelected = selectedKeys.includes(row.key);
        if (!familySelected && selectedChildren.length === 0)
          return <Typography.Text type="secondary">{moneyText(totalOf(row))}</Typography.Text>;
        const total =
          (familySelected ? (totalOf(row) ?? 0) : 0) +
          selectedChildren.reduce((sum, child) => sum + (totalOf(child) ?? 0), 0);
        return selectedChildren.length > 0 ? (
          <Tooltip
            title={[
              ...(familySelected ? [`${t('invoices.Family')} ${moneyText(totalOf(row))}`] : []),
              ...selectedChildren.map(child => `${child.name} ${moneyText(totalOf(child))}`)
            ].join(' + ')}
          >
            <Typography.Text strong>{formatMoney(total)}</Typography.Text>
          </Tooltip>
        ) : (
          formatMoney(total)
        );
      }
    }
  ];

  /** Step 1: the defaults of all the invoices */
  const defaultsForm = (
    <Form<ICreateInvoiceForm>
      form={form}
      layout="vertical"
      style={step === 0 ? undefined : { display: 'none' }}
      initialValues={{
        title: eventFees?.title ?? '',
        messageTemplate: eventFees?.messageTemplate ?? '',
        dueDate: eventFees?.dueDate ?? dayjs().add(clubModel.invoice.daysToDueDate, 'days'),
        invoiceFee: clubModel.invoice.invoiceFee ?? 3
      }}
    >
      <Row gutter={12}>
        <Col xs={24} md={12}>
          <FormItem name="title" label={t('invoices.Title')} rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={128} placeholder="Medlemsavgift 2026" />
          </FormItem>
        </Col>
        <Col xs={24} md={12}>
          <FormItem
            name="messageTemplate"
            label={t('invoices.Message')}
            extra={t('invoices.MessageHint')}
            rules={[
              { required: true, whitespace: true },
              {
                // Only a warning, the message can be without the name
                warningOnly: true,
                validator: (_, value?: string) =>
                  value && hasNameWithoutBraces(value)
                    ? Promise.reject(new Error(t('invoices.MessageNameWarning')))
                    : Promise.resolve()
              }
            ]}
          >
            <Input maxLength={128} placeholder="Medlemsavgift 2026, {namn}" />
          </FormItem>
        </Col>
        <Col xs={12} md={6}>
          <FormItem label={t('invoices.InvoiceDate')}>
            <Input disabled value={dayjs().format(dateFormat)} />
          </FormItem>
        </Col>
        <Col xs={12} md={6}>
          <FormItem name="dueDate" label={t('invoices.DueDate')} rules={[{ required: true }]}>
            <DatePicker
              format={dateFormat}
              allowClear={false}
              disabledDate={date => date.isBefore(dayjs(), 'day')}
              style={{ width: '100%' }}
            />
          </FormItem>
        </Col>
        <Col xs={12} md={6}>
          <FormItem name="invoiceFee" label={t('invoices.InvoiceFee')} rules={[{ required: true }]}>
            <InputNumber min={0} precision={2} step={1} decimalSeparator="," suffix="kr" style={{ width: '100%' }} />
          </FormItem>
        </Col>
        {isEventFees ? (
          <Col xs={24} md={6}>
            <FormItem
              label={t('results.QueryStartDate') + ' – ' + t('results.QueryEndDate')}
              validateStatus={eventFees?.periodWarning ? 'warning' : undefined}
              help={eventFees?.periodWarning}
            >
              <Input disabled value={`${eventFees?.periodFrom} – ${eventFees?.periodTo}`} />
            </FormItem>
          </Col>
        ) : null}
      </Row>
      {!isEventFees ? (
        <>
          <Typography.Text strong>{t('invoices.DefaultAmounts')}</Typography.Text>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
            {t('invoices.DefaultAmountsHint')}
          </Typography.Paragraph>
          <Row gutter={12}>
            <Col xs={24} sm={8}>
              <FormItem name="amountFamily" label={t('invoices.AmountFamily')} extra={t('invoices.AmountFamilyHint')}>
                <InputNumber min={0} precision={2} decimalSeparator="," suffix="kr" style={{ width: '100%' }} />
              </FormItem>
            </Col>
          </Row>
          {/* The members by age, "the others" (all without age groups) is always the last row */}
          <AgeGroupsFields
            name="ageGroups"
            path={['ageGroups']}
            othersPrefix={[]}
            amounts={[
              { name: 'amountFamilyMember', label: t('invoices.AmountFamilyMember') },
              { name: 'amountUser', label: t('invoices.AmountUser') }
            ]}
          />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            {t('invoices.AgeHint', { year: dueDate?.year() ?? dayjs().year() })}
          </Typography.Paragraph>
          <Typography.Text strong>{t('invoices.ExtraServices')}</Typography.Text>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
            {t('invoices.ExtraServicesHint')}
          </Typography.Paragraph>
          <Form.List name="services">
            {(fields, { add, remove }) => (
              <>
                {fields.map(field => (
                  <ServiceBox key={field.key}>
                    <Form.Item hidden name={[field.name, 'id']}>
                      <Input />
                    </Form.Item>
                    <Space align="start" style={{ marginBottom: 8 }}>
                      <Form.Item
                        name={[field.name, 'name']}
                        style={{ marginBottom: 0 }}
                        rules={[{ required: true, whitespace: true, message: t('invoices.ServiceNameMissing') }]}
                      >
                        <Input
                          maxLength={100}
                          placeholder={t('invoices.ServiceNamePlaceholder')}
                          style={{ width: 220 }}
                        />
                      </Form.Item>
                      <Tooltip title={t('invoices.ServiceRemove')}>
                        <Button icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                      </Tooltip>
                    </Space>
                    <AgeGroupsFields
                      required
                      name={[field.name, 'ageGroups']}
                      path={['services', field.name, 'ageGroups']}
                      othersPrefix={[field.name]}
                      amounts={[{ name: 'amount', label: t('invoices.ServicePrice') }]}
                    />
                  </ServiceBox>
                ))}
                <Button
                  icon={<PlusOutlined />}
                  style={{ marginBottom: 8 }}
                  onClick={() => add({ id: `S${Date.now()}` })}
                >
                  {t('invoices.ServiceAdd')}
                </Button>
              </>
            )}
          </Form.List>
        </>
      ) : null}
    </Form>
  );

  /** Step 2: who gets the invoice, the buttons in the fixed top */
  const recipientsControls = (
    <>
      <Space wrap style={{ marginBottom: 8 }}>
        {familyKeys.length > 0 ? (
          <>
            <Button size="small" onClick={() => selectKeys(familyKeys, true)}>
              {t('invoices.SelectAllFamilies')}
            </Button>
            <Button size="small" onClick={() => selectKeys(familyKeys, false)}>
              {t('invoices.SelectNoFamilies')}
            </Button>
          </>
        ) : null}
        {userKeys.length > 0 ? (
          <>
            <Button size="small" onClick={() => selectKeys(userKeys, true)}>
              {isEventFees ? t('invoices.SelectAllCompetitors') : t('invoices.SelectAllUsers')}
            </Button>
            <Button size="small" onClick={() => selectKeys(userKeys, false)}>
              {isEventFees ? t('invoices.SelectNoCompetitors') : t('invoices.SelectNoUsers')}
            </Button>
          </>
        ) : null}
        {!isEventFees && usersWithoutFamilyKeys.length > 0 ? (
          <Button size="small" onClick={() => selectKeys(usersWithoutFamilyKeys, true)}>
            {t('invoices.SelectUsersWithoutFamily')}
          </Button>
        ) : null}
        <Button size="small" onClick={() => setSelectedKeys([])}>
          {t('invoices.SelectNone')}
        </Button>
        <Input.Search
          allowClear
          size="small"
          style={{ width: 200 }}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </Space>
      {isEventFees ? (
        <Typography.Paragraph type="secondary">{t('invoices.ZeroNotSelected')}</Typography.Paragraph>
      ) : null}
    </>
  );

  const recipientsStep = (
    <>
      {/* The header stays below the fixed top when the dialog body scrolls */}
      <Table<IRecipientRow>
        sticky={{ offsetHeader: topHeight }}
        size="small"
        rowKey="key"
        columns={columns}
        dataSource={shownRows}
        loading={!isEventFees && !recipientsData && !loadError}
        expandable={{
          expandedRowKeys: expandedKeys,
          onExpandedRowsChange: keys => setExpandedKeys([...keys])
        }}
        rowSelection={{
          checkStrictly: true,
          selectedRowKeys: selectedKeys,
          onChange: (_, __, info) => {
            // Only the rows shown (search) are changed by "select all"
            if (info.type === 'all') {
              const shownKeys = shownRows.flatMap(row => [row.key, ...(row.children ?? []).map(c => c.key)]);
              const allSelected = shownKeys.every(key => selectedKeys.includes(key));
              selectKeys(shownKeys, !allSelected);
            }
          },
          onSelect: (row, selected) => selectKeys([row.key], selected)
        }}
        pagination={false}
      />
    </>
  );

  /** Step 3: the amount and the message of each recipient, changed ones can be reset. The buttons in the fixed top. */
  const adjustControls = (
    <>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        {invoiceFee > 0 ? t('invoices.AdjustHintFee', { fee: formatMoney(invoiceFee) }) : t('invoices.AdjustHint')}
      </Typography.Paragraph>
      <Space wrap style={{ marginBottom: 8 }}>
        <Input.Search
          allowClear
          size="small"
          style={{ width: 200 }}
          value={adjustSearch}
          onChange={e => setAdjustSearch(e.target.value)}
        />
        {changedRows.length > 0 ? (
          <Button
            size="small"
            icon={<UndoOutlined />}
            onClick={() =>
              setChanges(old => {
                const all = { ...old };
                changedRows.forEach(row => delete all[row.key]);
                return all;
              })
            }
          >
            {t('invoices.ResetChanges', { count: changedRows.length })}
          </Button>
        ) : null}
      </Space>
      {services.length > 0 ? (
        <Space wrap style={{ marginBottom: 8 }}>
          <Typography.Text>{t('invoices.ServicesForAll')}</Typography.Text>
          {services.map(service => {
            const count = adjustRows.filter(row => included[row.key]?.includes(service.id)).length;
            return (
              <Checkbox
                key={service.id}
                checked={count > 0 && count === adjustRows.length}
                indeterminate={count > 0 && count < adjustRows.length}
                onChange={e =>
                  setIncludedFor(
                    adjustRows.map(row => row.key),
                    service.id,
                    e.target.checked
                  )
                }
              >
                {service.name}
              </Checkbox>
            );
          })}
        </Space>
      ) : null}
      <AdjustItem className="adjust-header">
        <Typography.Text strong>{t('invoices.Recipient')}</Typography.Text>
        <Typography.Text strong>{t('invoices.Message')}</Typography.Text>
        <Typography.Text strong>{t('invoices.Amount')}</Typography.Text>
        <span />
      </AdjustItem>
    </>
  );

  const adjustStep = (
    <>
      <AdjustList>
        {adjustRows.map(row => {
          const amount = amountOf(row);
          const rowMessage = messageOf(row);
          const changed = changes[row.key];
          return (
            <AdjustItem key={row.key}>
              <div className="adjust-name">{nameCell(row)}</div>
              <Input
                size="small"
                maxLength={128}
                value={rowMessage}
                status={
                  !rowMessage.trim() ? 'error' : rowMessage.length > SWISH_MESSAGE_MAX_LENGTH ? 'warning' : undefined
                }
                onChange={e => setChange(row, { message: e.target.value })}
              />
              <InputNumber
                size="small"
                min={0}
                precision={2}
                decimalSeparator=","
                suffix="kr"
                value={amount ?? null}
                status={amount == null ? 'error' : undefined}
                style={{ width: '100%' }}
                onChange={value => setChange(row, { amount: value ?? null })}
              />
              {changed ? (
                <Tooltip title={t('invoices.ResetChange')}>
                  <Button
                    size="small"
                    type="text"
                    icon={<UndoOutlined />}
                    onClick={() =>
                      setChanges(old => {
                        const all = { ...old };
                        delete all[row.key];
                        return all;
                      })
                    }
                  />
                </Tooltip>
              ) : (
                <span />
              )}
              {services.length > 0 ? (
                <Space wrap size={[12, 0]} className="adjust-services">
                  {services.map(service => (
                    <Checkbox
                      key={service.id}
                      checked={!!included[row.key]?.includes(service.id)}
                      onChange={e => setIncludedFor([row.key], service.id, e.target.checked)}
                    >
                      {service.name} {formatMoney(servicePriceOf(service, row))}
                    </Checkbox>
                  ))}
                  {servicesOf(row).length > 0 && totalOf(row) != null ? (
                    <Typography.Text strong>
                      {t('invoices.AmountWithServices', { total: formatMoney(totalOf(row) ?? 0) })}
                    </Typography.Text>
                  ) : null}
                </Space>
              ) : null}
            </AdjustItem>
          );
        })}
      </AdjustList>
      {missingAmount.length > 0 ? (
        <Typography.Paragraph type="danger" style={{ marginTop: 8, marginBottom: 0 }}>
          {t('invoices.AmountMissing', { count: missingAmount.length })}
        </Typography.Paragraph>
      ) : null}
    </>
  );

  return (
    // Only the body scrolls (not sideways), the steps, the lists and the buttons have no scroll of their own
    <CreateModal
      open
      destroyOnHidden
      width={900}
      title={isEventFees ? t('invoices.CreateEventFeeInvoices') : t('invoices.NewInvoice')}
      mask={{ closable: false }}
      footer={
        <Space wrap style={{ justifyContent: 'flex-end' }}>
          <Button disabled={saving} onClick={() => onClose(false)}>
            {t('common.Cancel')}
          </Button>
          {step > 0 ? (
            <Button disabled={saving} onClick={() => setStep(old => old - 1)}>
              {t('invoices.StepBack')}
            </Button>
          ) : null}
          {step < 2 ? (
            <Button type="primary" disabled={step === 1 && selectedRows.length === 0} onClick={onNext}>
              {t('invoices.StepNext')}
            </Button>
          ) : (
            <Button
              type="primary"
              loading={saving}
              disabled={selectedRows.length === 0 || missingAmount.length > 0 || missingMessage.length > 0}
              onClick={onOk}
            >
              {t('invoices.CreateInvoices')}
            </Button>
          )}
        </Space>
      }
      onCancel={() => !saving && onClose(false)}
    >
      <StickyTop ref={setTopElement}>
        <Steps
          // Horizontal also on a phone, the titles below the numbers
          responsive={false}
          titlePlacement="vertical"
          size="small"
          current={step}
          items={[
            { title: t('invoices.StepDefaults') },
            { title: t('invoices.StepRecipients') },
            { title: t('invoices.StepAdjust') }
          ]}
          style={{ marginBottom: 16 }}
          // Back to an earlier step, forward only with the buttons (they check the step)
          onChange={value => value < step && !saving && setStep(value)}
        />
        {step === 1 ? recipientsControls : null}
        {step === 2 ? adjustControls : null}
      </StickyTop>
      {defaultsForm}
      {loadError ? (
        <Alert
          showIcon
          type="error"
          style={{ marginBottom: 8 }}
          title={t('invoices.LoadFailed', { error: loadError, interpolation: { escapeValue: false } })}
        />
      ) : null}
      {step === 1 ? recipientsStep : null}
      {step === 2 ? adjustStep : null}
      {step === 2 && longestMessage && longestMessage.length > SWISH_MESSAGE_MAX_LENGTH ? (
        <Alert
          showIcon
          type="warning"
          style={{ marginTop: 8 }}
          title={t('invoices.MessageTooLong', { ...longestMessage, interpolation: { escapeValue: false } })}
        />
      ) : null}
      {step > 0 ? (
        <Typography.Paragraph strong style={{ marginTop: 8 }}>
          {t('invoices.NumberOfRecipients', { count: selectedRows.length, sum: formatMoney(totalSum) })}
        </Typography.Paragraph>
      ) : null}
      {progress ? (
        <>
          <Typography.Text>
            {t('invoices.LoadingFees')}
            {progress.text ? ` – ${progress.text}` : ''}
          </Typography.Text>
          <Progress percent={progress.total ? Math.round((progress.processed * 100) / progress.total) : 0} />
        </>
      ) : null}
    </CreateModal>
  );
});

export default CreateInvoiceModal;
