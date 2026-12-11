import dayjs from 'dayjs';
import { IInvoicePayer, IRegisteredPayment } from '../models/invoiceModel';
import { IAccountingTransaction, normalizeText } from './accountingImport';

/**
 * How well a payment in the bookkeeping matches an invoice, 0–100 %. In order of weight: the message (the message of
 * the invoice, or its invoice number), the amount (what is left, or the total) and last the name (the payer or the
 * member written by the bookkeeper: the recipient or a saved payer of the recipient, a little lower for someone in the
 * family of the recipient). A payment without a message (a Swish batch) is matched on the amount and the name, 5 %
 * less than with the whole message.
 * A correction (a debit of the income account, e.g. "Justering", negative) lowers what is paid, it is matched on the
 * name only, with an invoice that has that much paid.
 */

/** The invoice, only what the matching needs */
export interface IMatchInvoice {
  invoiceId: number;
  recipientName: string;
  message: string;
  userId: number | null;
  competitorId: number | null;
  familyId: number | null;
  invoiceDate: string;
  total: number;
  /** What is left to pay, 0 when paid */
  left: number;
  paid: number;
}

export interface IMatchPeople {
  users: { userId: number; name: string; competitorId: number | null; familyId: number | null }[];
  families: { familyId: number; familyName: string }[];
  familyCompetitors: { competitorId: number; name: string; familyId: number }[];
  payers: IInvoicePayer[];
}

export type NameMatch = 'RECIPIENT' | 'PAYER' | 'FAMILY' | 'SIMILAR' | 'SURNAME' | 'NONE';

export interface IInvoiceMatch {
  invoiceId: number;
  /** 0–100 */
  score: number;
  /** 0–1, null when the payment has no message */
  message: number | null;
  amount: number;
  name: number;
  nameMatch: NameMatch;
  /** The name in the payment that matched */
  matchedName?: string;
}

/** The weights of the message, the amount and the name, and without a message */
const WEIGHT_MESSAGE = 0.5;
const WEIGHT_AMOUNT = 0.3;
const WEIGHT_NAME = 0.2;
const WEIGHT_AMOUNT_NO_MESSAGE = 0.55;
const WEIGHT_NAME_NO_MESSAGE = 0.45;
/** Without a message (a Swish batch) it is never certain, a little less than a payment with the whole message */
const NO_MESSAGE_FACTOR = 0.95;
/** The message names the recipient (in the message or as the payer), the rest is the same for the whole batch */
const MESSAGE_NAME_SHARE = 0.6;
/** Someone in the family of the recipient */
const FAMILY_FACTOR = 0.85;
/** Paid long before the invoice was made, probably something else */
const DAYS_BEFORE_INVOICE = 45;
const EARLY_FACTOR = 0.6;
/** At most this much from what is left is almost right (öresavrundning, a fee forgotten), as in the workbook */
const ALMOST_AMOUNT = 10;

/** The recipient of an invoice or a payer, U12, C5 or F3 */
export const recipientKey = (r: { userId: number | null; competitorId: number | null; familyId: number | null }) =>
  r.userId ? `U${r.userId}` : r.competitorId ? `C${r.competitorId}` : `F${r.familyId}`;

export const levenshtein = (a: string, b: string) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
};

const tokensOf = (value: string) =>
  normalizeText(value)
    .split(' ')
    .filter(t => t.length > 0);

/** The same name part, one letter wrong in a longer one (Myren/Myrén is already the same) */
const sameNamePart = (a: string, b: string) =>
  a === b ||
  (a.length >= 5 &&
    b.length >= 5 &&
    Math.abs(a.length - b.length) <= 1 &&
    (a[0] === b[0] || a[1] === b[1]) &&
    levenshtein(a, b) <= 1);

/**
 * 1 the same name (any order and case, without accents), 0.95 all parts of the shorter in the longer (a middle name),
 * up to 0.9 almost the same, otherwise 0
 */
export const nameSimilarity = (a: string, b: string) => {
  const ta = tokensOf(a);
  const tb = tokensOf(b);
  if (!ta.length || !tb.length) return 0;
  const sortedA = [...ta].sort().join(' ');
  const sortedB = [...tb].sort().join(' ');
  if (sortedA === sortedB) return 1;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const common = short.filter(t => long.some(u => sameNamePart(t, u))).length;
  if (short.length >= 2 && common === short.length) return 0.95;
  // Almost the same needs a part in common (and is costly)
  if (common === 0 || Math.abs(sortedA.length - sortedB.length) > 0.15 * Math.max(sortedA.length, sortedB.length))
    return 0;
  const ratio = 1 - levenshtein(sortedA, sortedB) / Math.max(sortedA.length, sortedB.length);
  return ratio >= 0.85 ? Math.round(ratio * 0.9 * 100) / 100 : 0;
};

/** The last part of the name (the surname) */
const surname = (name: string) => tokensOf(name).pop() ?? '';

/** At most this much from what is left (or the total) is öresavrundning, almost right */
const ROUNDING_AMOUNT = 0.5;
const within = (a: number, b: number, most: number) => Math.abs(a - b) < most + 0.005;

/**
 * 1 what is left, 0.95 öresavrundning of what is left, 0.9 the total (a part is paid), 0.85 öresavrundning of the
 * total, 0.8 at most 10 kr from what is left, less for a part payment or more paid, 0 when nothing is left
 */
export const amountScore = (paid: number, left: number, total: number) => {
  if (paid <= 0 || left <= 0) return 0;
  if (within(paid, left, 0)) return 1;
  if (within(paid, left, ROUNDING_AMOUNT)) return 0.95;
  if (within(paid, total, 0)) return 0.9;
  if (within(paid, total, ROUNDING_AMOUNT)) return 0.85;
  if (Math.abs(paid - left) <= Math.min(ALMOST_AMOUNT, left * 0.1)) return 0.8;
  return paid < left ? (0.5 * paid) / left : (0.4 * left) / paid;
};

/** The invoice numbers written in the message, "faktura 123", "fakturanr: 123", "#123" */
const invoiceNumbersIn = (text: string) =>
  [...text.matchAll(/(?:faktura(?:nr|nummer)?|fakt|fnr|invoice|#)\s*[.:]?\s*(?:nr\.?\s*)?(\d+)\b/gi)].map(m =>
    Number(m[1])
  );

interface IPreparedTransaction {
  tx: IAccountingTransaction;
  hasMessage: boolean;
  tokens: string[];
  compact: string;
  /** The message and the names of the payment, where the message looks for the name of the recipient */
  nameTokens: string[];
  nameCompact: string;
  invoiceNumbers: number[];
  names: string[];
  /** The share of the batch part of an invoice message found, by the words */
  otherShare: Map<string, number>;
}

interface IPreparedInvoice {
  invoice: IMatchInvoice;
  nameTokens: string[];
  otherTokens: string[];
  familyNames: string[];
  payerNames: string[];
  familyPayerNames: string[];
  surnames: string[];
  earliestDate: string;
}

/** A word of the invoice message is in the payment message: the same, inside it (täv.avg → tavlavg) or shortened */
const tokenFound = (token: string, tokens: string[], compact: string) =>
  tokens.includes(token) ||
  (token.length >= 3 && compact.includes(token)) ||
  tokens.some(u => (u.length >= 3 && token.startsWith(u)) || (token.length >= 3 && u.startsWith(token))) ||
  (token.length >= 5 && tokens.some(u => sameNamePart(u, token)));

/** The longer words count more */
const foundShare = (needles: string[], tokens: string[], compact: string) => {
  const weight = needles.reduce((sum, t) => sum + t.length, 0);
  return weight === 0
    ? 0
    : needles.filter(t => tokenFound(t, tokens, compact)).reduce((sum, t) => sum + t.length, 0) / weight;
};

/** A word of the payment: in the invoice (OK), only in the family of the recipient (PARTLY), or not at all (WRONG) */
export type WordMark = 'OK' | 'PARTLY' | 'WRONG';

/** A piece of a text of the payment, a word with its mark (spaces and separators without) */
export interface IMarkedText {
  text: string;
  mark?: WordMark;
}

/** What of the payment is right for the invoice, shown in the list to see how the match is made */
export interface IMatchMarks {
  /**
   * OK when it is what is left or the total, PARTLY at most 0,50 kr from it (öresavrundning), undefined for a
   * correction (not compared)
   */
  amount?: WordMark;
  /** Each name of the payment (info and payer), the words marked */
  names: Map<string, IMarkedText[]>;
  /** The text: the payer part as a name, the message by its words; a batch text (no message) isn't marked */
  text: IMarkedText[];
}

/** The same word, or one in the other: "tävl" of "täv", "tavlavg" has "avg", "avgift" starts with "avg" */
const sameWord = (invoiceToken: string, token: string) =>
  invoiceToken === token ||
  (invoiceToken.length >= 3 && token.includes(invoiceToken)) ||
  (token.length >= 3 && invoiceToken.startsWith(token)) ||
  sameNamePart(invoiceToken, token);

/**
 * The words and the separators of a text, each word marked by its tokens (all found OK, none WRONG, else PARTLY).
 * Words next to each other with the same mark are one piece ("Anders Sundelin" in one green box).
 */
const markWords = (text: string, markOf: (token: string) => WordMark): IMarkedText[] => {
  const pieces: IMarkedText[] = text
    .split(/(\s+|[/,;:()]+)/)
    .filter(piece => piece !== '')
    .map(piece => {
      const tokens = tokensOf(piece);
      if (tokens.length === 0) return { text: piece };
      const marks = tokens.map(markOf);
      const mark: WordMark = marks.every(m => m === 'OK') ? 'OK' : marks.every(m => m === 'WRONG') ? 'WRONG' : 'PARTLY';
      return { text: piece, mark };
    });
  const merged: IMarkedText[] = [];
  pieces.forEach((piece, index) => {
    const previous = merged[merged.length - 1];
    const next = pieces[index + 1];
    if (previous?.mark && !piece.mark && /^\s+$/.test(piece.text) && next?.mark === previous.mark) {
      previous.text += piece.text;
    } else if (previous?.mark && piece.mark === previous.mark && /\s$/.test(previous.text)) {
      previous.text += piece.text;
    } else {
      merged.push({ ...piece });
    }
  });
  return merged;
};

/** Words that tell the payment is for a family, right for an invoice to a family */
const familyWords = ['fam', 'familj', 'familjen', 'family'];

/** Matches the payments of an import with the invoices, the people and the saved payers are loaded once */
export class PaymentMatcher {
  private readonly invoices: IPreparedInvoice[];
  private readonly nameCache = new Map<string, number>();
  private readonly prepared = new Map<number, IPreparedTransaction>();
  private readonly byId: Map<number, IPreparedInvoice>;

  constructor(invoices: IMatchInvoice[], people: IMatchPeople) {
    const userFamily = new Map(people.users.filter(u => u.familyId).map(u => [u.userId, u.familyId as number]));
    const competitorFamily = new Map(people.familyCompetitors.map(c => [c.competitorId, c.familyId]));
    people.users.forEach(u => {
      if (u.competitorId && u.familyId && !competitorFamily.has(u.competitorId))
        competitorFamily.set(u.competitorId, u.familyId);
    });
    const familyNames = new Map<number, string[]>();
    const addFamilyName = (familyId: number, name: string) =>
      familyNames.set(familyId, [...(familyNames.get(familyId) ?? []), name]);
    people.families.forEach(f => addFamilyName(f.familyId, f.familyName));
    people.familyCompetitors.forEach(c => addFamilyName(c.familyId, c.name));
    people.users.forEach(u => u.familyId && addFamilyName(u.familyId, u.name));
    const payers = new Map<string, string[]>();
    people.payers.forEach(p => payers.set(recipientKey(p), [...(payers.get(recipientKey(p)) ?? []), p.payerName]));

    this.invoices = invoices.map(invoice => {
      const familyId =
        invoice.familyId ??
        (invoice.competitorId ? competitorFamily.get(invoice.competitorId) : undefined) ??
        (invoice.userId ? userFamily.get(invoice.userId) : undefined);
      const recipientTokens = tokensOf(invoice.recipientName);
      const messageTokens = tokensOf(invoice.message).filter(t => t.length >= 2);
      const names = familyId ? (familyNames.get(familyId) ?? []) : [];
      return {
        invoice,
        // The name of the recipient in the message, the rest is the same for the whole batch ("täv avg 2026")
        nameTokens: messageTokens.filter(t => recipientTokens.includes(t)),
        otherTokens: messageTokens.filter(t => !recipientTokens.includes(t)),
        familyNames: names,
        payerNames: payers.get(recipientKey(invoice)) ?? [],
        familyPayerNames: familyId && !invoice.familyId ? (payers.get(`F${familyId}`) ?? []) : [],
        surnames: [...new Set([invoice.recipientName, ...names].map(surname).filter(s => s.length >= 3))],
        earliestDate: invoice.invoiceDate
          ? dayjs(invoice.invoiceDate.substring(0, 10)).subtract(DAYS_BEFORE_INVOICE, 'day').format('YYYY-MM-DD')
          : ''
      };
    });
    this.byId = new Map(this.invoices.map(i => [i.invoice.invoiceId, i]));
  }

  private similarity(a: string, b: string) {
    const key = `${a}\u0000${b}`;
    let value = this.nameCache.get(key);
    if (value === undefined) {
      value = nameSimilarity(a, b);
      this.nameCache.set(key, value);
    }
    return value;
  }

  private prepare(tx: IAccountingTransaction) {
    let prepared = this.prepared.get(tx.id);
    if (!prepared) {
      const tokens = tokensOf(tx.message);
      const names = [...new Set([tx.info, tx.payer].map(n => n.trim()).filter(n => n.length > 0))];
      const nameTokens = [...tokens, ...names.flatMap(tokensOf)];
      prepared = {
        tx,
        // Some letters, not only a date or a number
        hasMessage: tokens.some(t => /[a-z]{2,}/.test(t)),
        tokens,
        compact: tokens.join(''),
        nameTokens,
        nameCompact: nameTokens.join(''),
        invoiceNumbers: invoiceNumbersIn(tx.message),
        names,
        otherShare: new Map()
      };
      this.prepared.set(tx.id, prepared);
    }
    return prepared;
  }

  private nameScore(p: IPreparedTransaction, inv: IPreparedInvoice) {
    let best: { name: number; nameMatch: NameMatch; matchedName?: string } = { name: 0, nameMatch: 'NONE' };
    const consider = (name: number, nameMatch: NameMatch, matchedName: string) => {
      if (name > best.name) best = { name, nameMatch, matchedName };
    };
    p.names.forEach(name => {
      const recipient = this.similarity(name, inv.invoice.recipientName);
      consider(recipient, recipient === 1 ? 'RECIPIENT' : 'SIMILAR', name);
      inv.payerNames.forEach(payer => this.similarity(name, payer) >= 0.95 && consider(1, 'PAYER', name));
      inv.familyPayerNames.forEach(payer => this.similarity(name, payer) >= 0.95 && consider(0.95, 'PAYER', name));
      inv.familyNames.forEach(member => consider(this.similarity(name, member) * FAMILY_FACTOR, 'FAMILY', name));
      if (best.name < 0.4 && inv.surnames.includes(surname(name))) consider(0.4, 'SURNAME', name);
    });
    return best;
  }

  private messageScore(p: IPreparedTransaction, inv: IPreparedInvoice) {
    if (!p.hasMessage) return null;
    if (p.invoiceNumbers.includes(inv.invoice.invoiceId)) return 1;
    const otherKey = inv.otherTokens.join(' ');
    let other = p.otherShare.get(otherKey);
    if (other === undefined) {
      other = foundShare(inv.otherTokens, p.tokens, p.compact);
      p.otherShare.set(otherKey, other);
    }
    if (inv.nameTokens.length === 0) return other;
    // "Tävlingsavgifter 2026" from Sofia Swartz names Sofia Swartz as well as "Täv.avg 2026 Sofia Swartz"
    return (
      (1 - MESSAGE_NAME_SHARE) * other + MESSAGE_NAME_SHARE * foundShare(inv.nameTokens, p.nameTokens, p.nameCompact)
    );
  }

  /** The match with one invoice (also a paid one, chosen by hand), undefined when it isn't one of the matcher */
  matchWith(tx: IAccountingTransaction, invoiceId: number, left?: number) {
    const invoice = this.byId.get(invoiceId);
    return invoice ? this.match(tx, invoice, left) : undefined;
  }

  /**
   * The words of the names and the text of the payment, and the amount, marked for the invoice: what in them is right,
   * only right for the family, or wrong. undefined when the invoice isn't one of the matcher.
   */
  marks(tx: IAccountingTransaction, invoiceId: number, left?: number): IMatchMarks | undefined {
    const inv = this.byId.get(invoiceId);
    if (!inv) return undefined;
    const p = this.prepare(tx);
    const recipientTokens = [inv.invoice.recipientName, ...inv.payerNames].flatMap(tokensOf);
    const familyTokens = [...inv.familyNames, ...inv.familyPayerNames].flatMap(tokensOf);
    const nameMark = (token: string): WordMark =>
      recipientTokens.some(t => sameNamePart(t, token))
        ? 'OK'
        : familyTokens.some(t => sameNamePart(t, token))
          ? 'PARTLY'
          : 'WRONG';
    const messageTokens = [...inv.nameTokens, ...inv.otherTokens];
    const messageMark = (token: string): WordMark =>
      (/^\d+$/.test(token) && p.invoiceNumbers.includes(inv.invoice.invoiceId) && Number(token) === invoiceId) ||
      messageTokens.some(t => sameWord(t, token)) ||
      (!!inv.invoice.familyId && familyWords.includes(token)) ||
      recipientTokens.some(t => sameNamePart(t, token))
        ? 'OK'
        : familyTokens.some(t => sameNamePart(t, token))
          ? 'PARTLY'
          : 'WRONG';
    const names = new Map(p.names.map(name => [name, markWords(name, nameMark)]));
    let text: IMarkedText[] = [{ text: tx.text }];
    const separator = tx.text.indexOf(' / ');
    if (tx.payer && separator > 0) {
      text = [
        ...markWords(tx.text.substring(0, separator), nameMark),
        { text: ' / ' },
        ...(p.hasMessage ? markWords(tx.text.substring(separator + 3), messageMark) : [{ text: tx.message }])
      ];
    } else if (p.hasMessage) {
      text = markWords(tx.text, messageMark);
    }
    const score = amountScore(tx.amount, left ?? inv.invoice.left, inv.invoice.total);
    const amount: WordMark | undefined =
      tx.amount <= 0 ? undefined : score === 1 || score === 0.9 ? 'OK' : score >= 0.85 ? 'PARTLY' : 'WRONG';
    return { amount, names, text };
  }

  /** Every invoice, the best first, to choose by hand */
  allMatches(tx: IAccountingTransaction) {
    return this.invoices
      .map(invoice => this.match(tx, invoice))
      .sort((a, b) => b.score - a.score || a.invoiceId - b.invoiceId);
  }

  /**
   * The match of the payment with the invoice. left: what is left after the other payments of the import. A correction
   * (negative) is matched on the name only.
   */
  match(tx: IAccountingTransaction, invoice: IPreparedInvoice, left = invoice.invoice.left): IInvoiceMatch {
    const p = this.prepare(tx);
    const name = this.nameScore(p, invoice);
    if (tx.amount <= 0) {
      return {
        invoiceId: invoice.invoice.invoiceId,
        score: Math.round(name.name * 100),
        message: null,
        amount: 0,
        ...name
      };
    }
    const message = this.messageScore(p, invoice);
    const amount = amountScore(tx.amount, left, invoice.invoice.total);
    let score =
      message === null
        ? NO_MESSAGE_FACTOR * (WEIGHT_AMOUNT_NO_MESSAGE * amount + WEIGHT_NAME_NO_MESSAGE * name.name)
        : WEIGHT_MESSAGE * message + WEIGHT_AMOUNT * amount + WEIGHT_NAME * name.name;
    if (tx.date && invoice.earliestDate && tx.date < invoice.earliestDate) score *= EARLY_FACTOR;
    return {
      invoiceId: invoice.invoice.invoiceId,
      score: Math.round(score * 100),
      message,
      amount,
      ...name
    };
  }

  /**
   * The invoices the payment can be for, the best first: a payment for an invoice with something left, a correction
   * for an invoice with as much paid. left and paid: after the other payments of the import.
   */
  matches(tx: IAccountingTransaction, left?: Map<number, number>, paid?: Map<number, number>): IInvoiceMatch[] {
    if (tx.amount === 0) return [];
    return this.invoices
      .filter(i =>
        tx.amount > 0
          ? (left?.get(i.invoice.invoiceId) ?? i.invoice.left) > 0
          : (paid?.get(i.invoice.invoiceId) ?? i.invoice.paid) + tx.amount >= -0.005
      )
      .map(invoice => this.match(tx, invoice, left?.get(invoice.invoice.invoiceId)))
      .sort((a, b) => b.score - a.score || a.invoiceId - b.invoiceId);
  }

  /** The best invoice of the payment */
  best(tx: IAccountingTransaction): IInvoiceMatch | undefined {
    return this.matches(tx)[0];
  }

  /**
   * The invoice of each payment from minScore, when the name or the message points at it (never the amount only).
   * The best pairs of all first, an invoice takes payments until nothing is left of it, then the corrections from the
   * names with what is paid (with the payments of the import).
   */
  autoMap(transactions: IAccountingTransaction[], minScore = MIN_AUTO_SCORE) {
    const left = new Map(this.invoices.map(i => [i.invoice.invoiceId, i.invoice.left]));
    const paid = new Map(this.invoices.map(i => [i.invoice.invoiceId, i.invoice.paid]));
    const mapped = new Map<number, IInvoiceMatch>();
    const pointed = (m: IInvoiceMatch) => m.name >= 0.4 || (m.message ?? 0) >= 0.6;
    const assign = (
      payments: IAccountingTransaction[],
      fits: (tx: IAccountingTransaction, invoiceId: number) => boolean
    ) =>
      payments
        .flatMap(tx => this.matches(tx, left, paid).map(match => ({ tx, match })))
        .filter(({ match }) => match.score >= minScore && pointed(match))
        .sort((a, b) => b.match.score - a.match.score || a.tx.id - b.tx.id)
        .forEach(({ tx, match }) => {
          if (mapped.has(tx.id) || !fits(tx, match.invoiceId)) return;
          mapped.set(tx.id, match);
          const round = (value: number) => Math.round(value * 100) / 100;
          left.set(match.invoiceId, round((left.get(match.invoiceId) ?? 0) - tx.amount));
          paid.set(match.invoiceId, round((paid.get(match.invoiceId) ?? 0) + tx.amount));
        });
    assign(
      transactions.filter(tx => tx.amount > 0),
      (_, invoiceId) => (left.get(invoiceId) ?? 0) > 0
    );
    assign(
      transactions.filter(tx => tx.amount < 0),
      (tx, invoiceId) => (paid.get(invoiceId) ?? 0) + tx.amount >= -0.005
    );
    return mapped;
  }
}

/**
 * The voucher and the payer in the history comment of a payment from the bookkeeping, "Fortnox ver A935: Name"
 * (paymentImportComment in php/invoices/invoices.php)
 */
export const parseImportComment = (comment: string | null) => {
  const match = / ver (.+?):\s?(.*)$/.exec(comment ?? '');
  return match ? { voucher: match[1], payer: match[2] } : undefined;
};

/** The voucher as saved by the server: without ":" and at most 32 characters */
const savedVoucher = (voucher: string) => voucher.replace(/:/g, '').trim().substring(0, 32);

/** A payment by hand or with Swish on the web this many days from the payment in the bookkeeping may be the same */
const POSSIBLE_DAYS = 7;

export interface IRegisteredMatch {
  /** Registered from the bookkeeping before (the same voucher, date, payer and amount, or the parts of it) */
  registered?: IRegisteredPayment[];
  /** A payment of the same amount without voucher (by hand or Swish) on the best invoice, a few days apart */
  possible?: IRegisteredPayment;
}

/**
 * The payments of the export that are already in the history of the invoices, each payment of the history once.
 * Nothing of an earlier export is saved, the history of the invoices has the voucher and the payer.
 */
export const findRegistered = (
  transactions: IAccountingTransaction[],
  registered: IRegisteredPayment[],
  bestInvoiceId: (tx: IAccountingTransaction) => number | undefined
) => {
  const result = new Map<number, IRegisteredMatch>();
  const byVoucher = new Map<string, IRegisteredPayment[]>();
  const withoutVoucher: IRegisteredPayment[] = [];
  const voucherKey = (date: string, voucher: string, payer: string) =>
    `${date}|${normalizeText(voucher)}|${normalizeText(payer)}`;
  registered.forEach(r => {
    const parsed = parseImportComment(r.comment);
    if (parsed) {
      const key = voucherKey(r.date, parsed.voucher, parsed.payer);
      byVoucher.set(key, [...(byVoucher.get(key) ?? []), r]);
    } else {
      withoutVoucher.push(r);
    }
  });
  transactions.forEach(tx => {
    if (!tx.voucher || tx.amount === 0) return;
    const entries = byVoucher.get(voucherKey(tx.date, savedVoucher(tx.voucher), (tx.info || tx.payer).trim()));
    if (!entries?.length) return;
    const index = entries.findIndex(r => Math.abs(r.amount - tx.amount) < 0.005);
    if (index >= 0) {
      result.set(tx.id, { registered: entries.splice(index, 1) });
    } else if (Math.abs(entries.reduce((sum, r) => sum + r.amount, 0) - tx.amount) < 0.005) {
      // Split on several invoices
      result.set(tx.id, { registered: entries.splice(0, entries.length) });
    }
  });
  const used = new Set<IRegisteredPayment>();
  transactions.forEach(tx => {
    if (result.has(tx.id) || tx.amount === 0) return;
    const invoiceId = bestInvoiceId(tx);
    const possible = withoutVoucher.find(
      r =>
        !used.has(r) &&
        r.invoiceId === invoiceId &&
        Math.abs(r.amount - tx.amount) < 0.005 &&
        Math.abs(dayjs(r.date).diff(dayjs(tx.date), 'day')) <= POSSIBLE_DAYS
    );
    if (possible) {
      used.add(possible);
      result.set(tx.id, { possible });
    }
  });
  return result;
};

/** A payment is mapped to an invoice by itself from this match */
export const MIN_AUTO_SCORE = 50;

export type MatchLevel = 'GREEN' | 'ORANGE' | 'RED';

/** Over 90 % green, over 50 % orange, otherwise red */
export const matchLevel = (score: number): MatchLevel => (score > 90 ? 'GREEN' : score > 50 ? 'ORANGE' : 'RED');

/**
 * The payer to save for the recipient: someone outside the family (the name doesn't match the recipient, a saved payer
 * or the family), undefined when the payment has no name
 */
export const payerToSave = (tx: IAccountingTransaction, match: IInvoiceMatch | undefined) => {
  const name = (tx.info || tx.payer).trim();
  if (!name || !match) return undefined;
  // The recipient (also almost the same name), a saved payer or someone in the family
  const known = match.nameMatch !== 'SURNAME' && match.nameMatch !== 'NONE' && match.name >= 0.8;
  return known ? undefined : name;
};
