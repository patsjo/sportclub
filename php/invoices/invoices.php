<?php
//############################################################
//# File:    invoices.php                                    #
//# Created: 2026-11-17                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# Invoices paid with Swish, see README "Invoices and       #
//# Swish". Parameters: iType                                #
//#  For the logged in user:                                 #
//#   MY                my invoices                          #
//#   SWISH_START       invoiceId, a payment request to      #
//#                     Swish (token and QR code)            #
//#   SWISH_STATUS      paymentId                            #
//#   SWISH_CANCEL      paymentId                            #
//#   MARK_HANDLED      invoiceId, date, comment: paid or a  #
//#                     payment registered in the bank,      #
//#                     handled false removes the mark       #
//#   EVENT_FEE_PERIODS the invoiced periods of event fees,  #
//#                     the next period starts the day after #
//#  For administrators and the economy responsible:         #
//#   OVERVIEW          all invoices, grouped in batches     #
//#   HISTORY           invoiceId                            #
//#   RECIPIENTS        users and families                   #
//#   MAIL_TEMPLATES    the templates of the invoice and the #
//#                     reminder, the defaults and the       #
//#                     fields                               #
//#   CREATE            a batch with one invoice per         #
//#                     recipient (amount and message of     #
//#                     each)                                #
//#  Only for the economy responsible:                       #
//#   SET_STATUS        invoiceIds, status, paidAmount,      #
//#                     comment                              #
//#   SET_AMOUNT        invoiceIds, amount, comment: the new #
//#                     amount (without the invoice fee)     #
//#   REMIND            invoiceIds, payment: emails a        #
//#                     reminder (the template REMINDER)     #
//#   SEND_INVOICES     invoiceIds, payment: emails the      #
//#                     invoice (the template INVOICE)       #
//#   SAVE_MAIL_TEMPLATES templates (INVOICE and REMINDER,   #
//#                     subject and body, null = default)    #
//#   MAIL_TEXTS        type, invoiceIds, payment, template  #
//#                     (optional, not saved): the texts of  #
//#                     the mails, for the preview and to    #
//#                     print for members without email      #
//#   DELETE_INVOICE    invoiceIds (or invoiceId), only when #
//#                     nothing is paid. The batch is        #
//#                     deleted with its last invoice.       #
//#   PAYMENT_IMPORT_INFO the saved payers and the payments  #
//#                     in the history of the invoices (the  #
//#                     last three years)                    #
//#   REGISTER_PAYMENTS source, payments (invoiceId, amount, #
//#                     date, voucher, payer) and payers to  #
//#                     save (payerName and the recipient):  #
//#                     the payments found in an export of   #
//#                     the accounting system. The export    #
//#                     isn't saved, only the payments of    #
//#                     the invoices (the history has the    #
//#                     voucher, never registered twice).    #
//#   DELETE_PAYER      payerId                              #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-17  PatSjo  Initial version                      #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/functions.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/users.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/invoices.php");

ValidLogin();

header("Cache-Control: no-cache, must-revalidate"); // HTTP/1.1
header("Expires: Mon, 26 Jul 1997 05:00:00 GMT"); // Date in the past

// Takes raw data from the request
$json = file_get_contents('php://input');
// Converts it into a PHP object
$input = json_decode($json === false ? '' : $json);
if (!is_object($input) || !isset($input->iType) || !is_string($input->iType))
{
  trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}

OpenDatabase();
$isAdmin = ValidGroup($cADMIN_GROUP_ID);
$isEconomy = ValidGroup($cECONOMY_GROUP_ID);
$overviewTypes = array('OVERVIEW', 'HISTORY', 'RECIPIENTS', 'CREATE', 'MAIL_TEMPLATES');
$economyTypes = array('SET_STATUS', 'SET_AMOUNT', 'REMIND', 'DELETE_INVOICE', 'PAYMENT_IMPORT_INFO', 'REGISTER_PAYMENTS', 'DELETE_PAYER',
                      'SEND_INVOICES', 'SAVE_MAIL_TEMPLATES', 'MAIL_TEXTS');
if ((in_array($input->iType, $overviewTypes, true) && !$isAdmin && !$isEconomy) ||
    (in_array($input->iType, $economyTypes, true) && !$isEconomy))
{
  NotAuthorized(true);
}

function inputInt($iInput, $iName, $iDefault = 0)
{
  return isset($iInput->$iName) && is_numeric($iInput->$iName) ? intval($iInput->$iName) : $iDefault;
}

function inputMoney($iInput, $iName, $iDefault = null)
{
  return isset($iInput->$iName) && is_numeric($iInput->$iName) ? invoiceMoney($iInput->$iName) : $iDefault;
}

function inputString($iInput, $iName, $iMaxLength)
{
  if (!isset($iInput->$iName) || !is_string($iInput->$iName))
  {
    return '';
  }
  $value = trim($iInput->$iName);
  return function_exists('mb_substr') ? mb_substr($value, 0, $iMaxLength) : substr($value, 0, $iMaxLength);
}

// A date YYYY-MM-DD, null when it isn't valid
function inputDate($iInput, $iName)
{
  $value = isset($iInput->$iName) && is_string($iInput->$iName) ? $iInput->$iName : '';
  if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $parts) !== 1 || !checkdate(intval($parts[2]), intval($parts[3]), intval($parts[1])))
  {
    return null;
  }
  return $value;
}

function inputIds($iInput, $iName)
{
  $ids = array();
  if (isset($iInput->$iName) && is_array($iInput->$iName))
  {
    foreach ($iInput->$iName as $id)
    {
      if (is_numeric($id) && intval($id) > 0)
      {
        $ids[intval($id)] = intval($id);
      }
    }
  }
  return array_values($ids);
}

// YYYY-MM-DD, null when it is missing or not a real date (e.g. 0000-00-00)
function invoiceBirthday($iValue)
{
  return is_string($iValue) && preg_match('/^(\d{4})-\d{2}-\d{2}/', $iValue, $parts) === 1 && intval($parts[1]) > 1900 ? substr($iValue, 0, 10) : null;
}

function moneyString($iValue)
{
  return number_format(invoiceMoney($iValue), 2, '.', '');
}

function addDays($iDate, $iDays)
{
  return date('Y-m-d', strtotime($iDate . ' ' . ($iDays >= 0 ? '+' : '') . intval($iDays) . ' days'));
}

$cINVOICE_EMAIL_SENT = !is_null(sqlFirstRow("SHOW COLUMNS FROM INVOICES LIKE 'EMAIL_SENT_DATE'"));
$cINVOICE_SELECT = "SELECT i.INVOICE_ID, i.BATCH_ID, i.USER_ID, i.COMPETITOR_ID, i.FAMILY_ID, i.RECIPIENT_NAME, i.MESSAGE, " .
                   "  i.AMOUNT, i.INVOICE_FEE, i.STATUS, i.PAID_AMOUNT, i.PAID_DATE, i.REMINDERS, i.LAST_REMINDER_DATE, " .
                   "  i.MEMBER_HANDLED_DATE, i.MEMBER_HANDLED_COMMENT, i.MEMBER_HANDLED_TIME, " .
                   "  hu.first_name AS HANDLED_FIRST_NAME, hu.last_name AS HANDLED_LAST_NAME, " .
                   "  b.BATCH_TYPE, b.TITLE, b.INVOICE_DATE, b.DUE_DATE, b.PERIOD_FROM, b.PERIOD_TO" .
                   // The date the invoice was emailed, the last part of patch 2.8
                   ($cINVOICE_EMAIL_SENT ? ", i.EMAIL_SENT_DATE " : " ") .
                   "FROM INVOICES i INNER JOIN INVOICE_BATCHES b ON (i.BATCH_ID = b.BATCH_ID) " .
                   "  LEFT OUTER JOIN users hu ON (i.MEMBER_HANDLED_BY_USER_ID = hu.user_id) ";

// A member can mark the invoice as handled (paid or a payment registered in the bank) at most this many days after the
// due date, the same as MEMBER_HANDLED_DAYS_AFTER_DUE in invoiceHelper.tsx
$cMEMBER_HANDLED_DAYS_AFTER_DUE = 7;

function invoiceFromRow($iRow)
{
  $x = new stdClass();
  $x->invoiceId = intval($iRow['INVOICE_ID']);
  $x->batchId = intval($iRow['BATCH_ID']);
  $x->batchType = $iRow['BATCH_TYPE'];
  $x->title = $iRow['TITLE'];
  $x->message = $iRow['MESSAGE'];
  $x->recipientName = $iRow['RECIPIENT_NAME'];
  $x->userId = is_null($iRow['USER_ID']) ? null : intval($iRow['USER_ID']);
  $x->competitorId = is_null($iRow['COMPETITOR_ID']) ? null : intval($iRow['COMPETITOR_ID']);
  $x->familyId = is_null($iRow['FAMILY_ID']) ? null : intval($iRow['FAMILY_ID']);
  $x->invoiceDate = $iRow['INVOICE_DATE'];
  $x->dueDate = $iRow['DUE_DATE'];
  // The end of the period of the event fees, its year is in the payment message
  $x->periodTo = $iRow['PERIOD_TO'];
  $x->amount = invoiceMoney($iRow['AMOUNT']);
  $x->invoiceFee = invoiceMoney($iRow['INVOICE_FEE']);
  $x->total = invoiceMoney($x->amount + $x->invoiceFee);
  $x->status = $iRow['STATUS'];
  $x->paidAmount = invoiceMoney($iRow['PAID_AMOUNT']);
  $x->paidDate = $iRow['PAID_DATE'];
  $x->reminders = intval($iRow['REMINDERS']);
  $x->lastReminderDate = $iRow['LAST_REMINDER_DATE'];
  $x->emailSentDate = isset($iRow['EMAIL_SENT_DATE']) ? $iRow['EMAIL_SENT_DATE'] : null;
  $x->isOverdue = $x->status == 'UNPAID' && $x->dueDate < date('Y-m-d');
  // Marked as handled by a member: paid on the date, or a payment registered in the bank for the date (in the future)
  $x->memberHandledDate = $iRow['MEMBER_HANDLED_DATE'];
  $x->memberHandledComment = $iRow['MEMBER_HANDLED_COMMENT'];
  $x->memberHandledTime = $iRow['MEMBER_HANDLED_TIME'];
  $x->memberHandledBy = is_null($iRow['MEMBER_HANDLED_DATE']) ? null : trim($iRow['HANDLED_FIRST_NAME'] . ' ' . $iRow['HANDLED_LAST_NAME']);
  $x->reminderEmails = 0;
  $x->rows = array();
  return $x;
}

// The invoices from the SQL, with their rows
function loadInvoices($iSql)
{
  $invoices = array();
  $index = array();
  $result = sqlQueryOrError($iSql);
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $invoice = invoiceFromRow($row);
    $index[$invoice->invoiceId] = count($invoices);
    array_push($invoices, $invoice);
  }
  \db\mysql_free_result($result);
  if (count($invoices) > 0)
  {
    $result = sqlQueryOrError("SELECT INVOICE_ID, DESCRIPTION, NUMBER_OF, TOTAL_FEE, AMOUNT FROM INVOICE_ROWS " .
                              "WHERE INVOICE_ID IN (" . implode(',', array_keys($index)) . ") ORDER BY INVOICE_ID, SORT_ORDER, ROW_ID");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->description = $row['DESCRIPTION'];
      $x->numberOf = intval($row['NUMBER_OF']);
      $x->totalFee = invoiceMoney($row['TOTAL_FEE']);
      $x->amount = invoiceMoney($row['AMOUNT']);
      array_push($invoices[$index[intval($row['INVOICE_ID'])]]->rows, $x);
    }
    \db\mysql_free_result($result);
    // How many email addresses a reminder is sent to, no reminder without any
    foreach (invoiceEmailsOf(array_keys($index)) as $invoiceId => $emails)
    {
      $invoices[$index[$invoiceId]]->reminderEmails = count($emails);
    }
  }
  return $invoices;
}

// The invoice, only when the user can see it (or is the economy responsible)
function loadMyInvoiceRow($iInvoiceId, $iForUpdate = false)
{
  global $user_id, $isEconomy, $cINVOICE_SELECT;
  return sqlFirstRow($cINVOICE_SELECT . sprintf("WHERE i.INVOICE_ID = %d", $iInvoiceId) .
                     ($isEconomy ? "" : " AND " . myInvoicesWhere($user_id)) . ($iForUpdate ? " FOR UPDATE" : ""));
}

// The Swish payment, only when the user can see the invoice
function loadMyPayment($iPaymentId)
{
  if (!isSwishPaymentId($iPaymentId))
  {
    trigger_error('Felaktig parameter "paymentId".', E_USER_ERROR);
  }
  $payment = sqlFirstRow(sprintf("SELECT PAYMENT_ID, INVOICE_ID, STATUS, CRE_DATE FROM SWISH_PAYMENTS WHERE PAYMENT_ID = '%s'", $iPaymentId));
  if (is_null($payment) || is_null(loadMyInvoiceRow(intval($payment['INVOICE_ID']))))
  {
    trigger_error('Betalningen finns inte.', E_USER_ERROR);
  }
  return $payment;
}

function paymentStatus($iPaymentId)
{
  $payment = sqlFirstRow(sprintf("SELECT s.STATUS, s.AMOUNT, s.ERROR_CODE, s.ERROR_MESSAGE, i.STATUS AS INVOICE_STATUS " .
                                 "FROM SWISH_PAYMENTS s INNER JOIN INVOICES i ON (s.INVOICE_ID = i.INVOICE_ID) WHERE s.PAYMENT_ID = '%s'", $iPaymentId));
  $x = new stdClass();
  $x->paymentId = $iPaymentId;
  $x->status = $payment['STATUS'];
  $x->amount = invoiceMoney($payment['AMOUNT']);
  $x->errorCode = $payment['ERROR_CODE'];
  $x->errorMessage = $payment['ERROR_MESSAGE'];
  $x->invoiceStatus = $payment['INVOICE_STATUS'];
  return $x;
}

function recipientName($iRecipient)
{
  if (!is_null($iRecipient->userId))
  {
    $row = sqlFirstRow(sprintf("SELECT first_name, last_name FROM users WHERE user_id = %d", $iRecipient->userId));
    return is_null($row) ? null : trim($row['first_name'] . ' ' . $row['last_name']);
  }
  if (!is_null($iRecipient->competitorId))
  {
    $row = sqlFirstRow(sprintf("SELECT FIRST_NAME, LAST_NAME FROM RACE_COMPETITORS WHERE COMPETITOR_ID = %d", $iRecipient->competitorId));
    return is_null($row) ? null : trim($row['FIRST_NAME'] . ' ' . $row['LAST_NAME']);
  }
  $row = sqlFirstRow(sprintf("SELECT FAMILY_NAME FROM RACE_FAMILIES WHERE FAMILY_ID = %d", $iRecipient->familyId));
  return is_null($row) ? null : trim($row['FAMILY_NAME']);
}

// The message of one invoice, {namn} or {name} is the name of the recipient
function invoiceMessage($iTemplate, $iName)
{
  $message = str_replace(array('{namn}', '{name}', '{NAMN}', '{NAME}'), $iName, $iTemplate);
  return function_exists('mb_substr') ? mb_substr($message, 0, 128) : substr($message, 0, 128);
}

// Nothing may be paid on an invoice that is deleted, then it must be cancelled instead
function assertNothingPaid($iWhere)
{
  $row = sqlFirstRow("SELECT COUNT(*) AS number_of FROM INVOICES i WHERE " . $iWhere .
                     " AND (i.PAID_AMOUNT > 0 OR EXISTS (SELECT 1 FROM SWISH_PAYMENTS s WHERE s.INVOICE_ID = i.INVOICE_ID AND s.STATUS IN ('CREATED', 'PAID')))");
  if (!is_null($row) && intval($row['number_of']) > 0)
  {
    trigger_error('Det finns betalningar, makulera fakturan i stället för att radera den.', E_USER_ERROR);
  }
}

// The statuses an invoice can change to from the status shown (PARTLY_PAID = unpaid with a paid amount), the same as
// allowedStatuses in invoiceHelper.tsx. A new partial payment is partly paid again. Cancelled only when nothing is
// paid, otherwise it is refunded.
function invoiceAllowedStatuses($iStatus, $iPaidAmount)
{
  switch ($iStatus)
  {
    case 'UNPAID':
      return array('PAID', 'PARTLY_PAID', 'OVERPAID', 'CANCELLED');
    case 'PARTLY_PAID':
      return array('PAID', 'PARTLY_PAID', 'OVERPAID', 'REFUNDED', 'UNPAID');
    case 'PAID':
      return array('OVERPAID', 'REFUNDED', 'UNPAID');
    case 'OVERPAID':
      return array('PAID', 'REFUNDED', 'UNPAID');
    case 'CANCELLED':
    case 'REFUNDED':
      // Something still paid can be refunded
      return $iPaidAmount > 0 ? array('REFUNDED', 'UNPAID') : array('UNPAID');
  }
  return array();
}

// The saved payers outside the family, the last part of patch 2.8
function invoicePayersTableExists()
{
  return !is_null(sqlFirstRow("SHOW TABLES LIKE 'INVOICE_PAYERS'"));
}

// The comment of a payment registered from the bookkeeping, e.g. "Fortnox ver A935: Ylvar Emanuelsson". " ver A935:"
// finds it when the same export is read again (paymentImportComment in ImportPaymentsModal.tsx reads it).
function paymentImportComment($iSource, $iVoucher, $iPayer)
{
  global $cPAYMENT_SOURCES;
  return cutString($cPAYMENT_SOURCES[$iSource] . ($iVoucher != '' ? ' ver ' . $iVoucher : '') . ':' . ($iPayer != '' ? ' ' . $iPayer : ''), 255);
}

// The accounting systems the payments are registered from
$cPAYMENT_SOURCES = array('FORTNOX' => 'Fortnox', 'BOKIO' => 'Bokio', 'SPIRIS' => 'Spiris', 'SPEEDLEDGER' => 'SpeedLedger',
                          'BL' => 'Björn Lundén', 'OTHER' => 'bokföringen');

function cutString($iValue, $iMaxLength)
{
  return function_exists('mb_substr') ? mb_substr($iValue, 0, $iMaxLength) : substr($iValue, 0, $iMaxLength);
}

// The name of the logged in user, {avsändare} in the mails
function senderName()
{
  global $user_id;
  $row = sqlFirstRow(sprintf("SELECT first_name, last_name FROM users WHERE user_id = %d", $user_id));
  return is_null($row) ? '' : trim($row['first_name'] . ' ' . $row['last_name']);
}

// The account of the club from the web page (the server values loaded at the login, else the club config)
function inputPayment($iInput)
{
  $payment = new stdClass();
  foreach (array('payee', 'accountType', 'account', 'iban', 'bic', 'bankName', 'swishNumber') as $name)
  {
    $payment->$name = isset($iInput->payment) && is_object($iInput->payment) ? inputString($iInput->payment, $name, 64) : '';
  }
  return $payment;
}

// A template from the input (subject at most 200 characters, body at most 10000), null when it is missing
function inputMailTemplate($iTemplate)
{
  if (!is_object($iTemplate) || !isset($iTemplate->subject) || !isset($iTemplate->body) || !is_string($iTemplate->subject) ||
      !is_string($iTemplate->body))
  {
    return null;
  }
  $subject = cutString(trim($iTemplate->subject), 200);
  $body = cutString(str_replace("\r\n", "\n", $iTemplate->body), 10000);
  if ($subject == '' || trim($body) == '')
  {
    trigger_error('Ämne och text måste fyllas i.', E_USER_ERROR);
  }
  return array('subject' => $subject, 'body' => $body);
}

function invoiceStatusName($iStatus)
{
  $names = array('UNPAID' => 'ej betald', 'PARTLY_PAID' => 'delbetald', 'PAID' => 'betald', 'OVERPAID' => 'överbetald',
                 'CANCELLED' => 'makulerad', 'REFUNDED' => 'återbetald');
  return isset($names[$iStatus]) ? $names[$iStatus] : $iStatus;
}

$rows = new stdClass();

switch ($input->iType)
{
  case 'MY':
    $rows->swishEnabled = swishEnabled();
    $rows->invoices = loadInvoices($cINVOICE_SELECT . "WHERE " . myInvoicesWhere($user_id) . " ORDER BY b.DUE_DATE DESC, i.INVOICE_ID DESC");
    $counts = myInvoiceCounts($user_id);
    $rows->unpaidInvoices = $counts->unpaid;
    $rows->overdueInvoices = $counts->overdue;
    $rows->nextInvoiceDueDate = $counts->nextDueDate;
    break;

  case 'MARK_HANDLED':
    // The member has paid on the date, or registered a payment in the bank for the date (at most 7 days after the due
    // date). handled false removes the mark. Only an unpaid invoice the user can see, also for the economy responsible.
    $invoice = sqlFirstRow($cINVOICE_SELECT . sprintf("WHERE i.INVOICE_ID = %d AND ", inputInt($input, 'invoiceId')) .
                           myInvoicesWhere($user_id) . " FOR UPDATE");
    if (is_null($invoice))
    {
      trigger_error('Fakturan finns inte.', E_USER_ERROR);
    }
    if ($invoice['STATUS'] != 'UNPAID')
    {
      trigger_error('Fakturan är redan betald eller makulerad.', E_USER_ERROR);
    }
    $paid = invoiceMoney($invoice['PAID_AMOUNT']);
    if (isset($input->handled) && $input->handled === false)
    {
      if (is_null($invoice['MEMBER_HANDLED_DATE']))
      {
        trigger_error('Fakturan är inte markerad som hanterad.', E_USER_ERROR);
      }
      sqlQueryOrError(sprintf("UPDATE INVOICES SET MEMBER_HANDLED_DATE = NULL, MEMBER_HANDLED_COMMENT = NULL, " .
                              "MEMBER_HANDLED_BY_USER_ID = NULL, MEMBER_HANDLED_TIME = NULL WHERE INVOICE_ID = %d", $invoice['INVOICE_ID']));
      addInvoiceHistory($invoice['INVOICE_ID'], 'UNPAID', 'UNPAID', $paid, $paid,
                        'Medlemmen tog bort markeringen som hanterad (' . $invoice['MEMBER_HANDLED_DATE'] . ').', null, $user_id);
    }
    else
    {
      $handledDate = inputDate($input, 'date');
      if (is_null($handledDate))
      {
        trigger_error('Datumet saknas.', E_USER_ERROR);
      }
      $today = date('Y-m-d');
      // A payment already made can be late, a payment registered for the future at most 7 days after the due date
      $lastDate = max($today, addDays($invoice['DUE_DATE'], $cMEMBER_HANDLED_DAYS_AFTER_DUE));
      if ($handledDate < $invoice['INVOICE_DATE'] || $handledDate > $lastDate)
      {
        trigger_error('Datumet måste vara mellan ' . $invoice['INVOICE_DATE'] . ' och ' . $lastDate . '.', E_USER_ERROR);
      }
      $comment = inputString($input, 'comment', 255);
      sqlQueryOrError(sprintf("UPDATE INVOICES SET MEMBER_HANDLED_DATE = '%s', MEMBER_HANDLED_COMMENT = %s, " .
                              "MEMBER_HANDLED_BY_USER_ID = %d, MEMBER_HANDLED_TIME = NOW() WHERE INVOICE_ID = %d",
                              $handledDate,
                              invoiceSqlString($comment),
                              $user_id,
                              $invoice['INVOICE_ID']));
      $historyComment = ($handledDate > $today ? 'Medlemmen har registrerat betalning i banken till ' : 'Medlemmen har betalat ') .
                        $handledDate . '.' . ($comment != '' ? ' ' . $comment : '');
      addInvoiceHistory($invoice['INVOICE_ID'], 'UNPAID', 'UNPAID', $paid, $paid,
                        function_exists('mb_substr') ? mb_substr($historyComment, 0, 255) : substr($historyComment, 0, 255),
                        null, $user_id);
    }
    $rows->invoices = loadInvoices($cINVOICE_SELECT . sprintf("WHERE i.INVOICE_ID = %d", $invoice['INVOICE_ID']));
    $counts = myInvoiceCounts($user_id);
    $rows->unpaidInvoices = $counts->unpaid;
    $rows->overdueInvoices = $counts->overdue;
    $rows->nextInvoiceDueDate = $counts->nextDueDate;
    break;

  case 'SWISH_START':
    if (!swishEnabled())
    {
      trigger_error('Betalning med Swish är inte påslaget.', E_USER_ERROR);
    }
    $invoice = loadMyInvoiceRow(inputInt($input, 'invoiceId'), true);
    if (is_null($invoice))
    {
      trigger_error('Fakturan finns inte.', E_USER_ERROR);
    }
    if ($invoice['STATUS'] != 'UNPAID')
    {
      trigger_error('Fakturan är redan betald eller makulerad.', E_USER_ERROR);
    }
    $left = invoiceMoney(invoiceMoney($invoice['AMOUNT']) + invoiceMoney($invoice['INVOICE_FEE']) - invoiceMoney($invoice['PAID_AMOUNT']));
    if ($left < 1)
    {
      trigger_error('Det finns inget att betala.', E_USER_ERROR);
    }
    // Only one payment at a time, an earlier unfinished payment of the invoice is cancelled
    $result = sqlQueryOrError(sprintf("SELECT PAYMENT_ID FROM SWISH_PAYMENTS WHERE INVOICE_ID = %d AND STATUS = 'CREATED'", $invoice['INVOICE_ID']));
    $oldPaymentIds = array();
    while ($row = \db\mysql_fetch_assoc($result))
    {
      array_push($oldPaymentIds, $row['PAYMENT_ID']);
    }
    \db\mysql_free_result($result);
    foreach ($oldPaymentIds as $oldPaymentId)
    {
      if (refreshSwishPayment($oldPaymentId) == 'CREATED')
      {
        swishCancelPaymentRequest($oldPaymentId);
        refreshSwishPayment($oldPaymentId);
      }
    }
    if (sqlFirstRow(sprintf("SELECT STATUS FROM INVOICES WHERE INVOICE_ID = %d", $invoice['INVOICE_ID']))['STATUS'] != 'UNPAID')
    {
      CommitDatabase();
      trigger_error('Fakturan är redan betald.', E_USER_ERROR);
    }

    // Saved before Swish is asked, so the callback finds the payment
    $paymentId = swishNewPaymentId();
    sqlQueryOrError(sprintf("INSERT INTO SWISH_PAYMENTS (PAYMENT_ID, INVOICE_ID, USER_ID, AMOUNT, STATUS, CRE_DATE, UPDATE_DATE) " .
                            "VALUES ('%s', %d, %d, %s, 'CREATED', NOW(), NOW())",
                            $paymentId, $invoice['INVOICE_ID'], $user_id, moneyString($left)));
    CommitDatabase();
    $response = swishCreatePaymentRequest($paymentId, $invoice['INVOICE_ID'], $left, $invoice['MESSAGE']);
    if ($response->status != 201)
    {
      sqlQueryOrError(sprintf("DELETE FROM SWISH_PAYMENTS WHERE PAYMENT_ID = '%s'", $paymentId));
      CommitDatabase();
      trigger_error(swishErrorText($response), E_USER_ERROR);
    }
    $rows->paymentId = $paymentId;
    $rows->amount = $left;
    $rows->token = isset($response->headers['paymentrequesttoken']) ? $response->headers['paymentrequesttoken'] : null;
    $rows->qrCode = is_null($rows->token) ? null : swishQrCode($rows->token);
    break;

  case 'SWISH_STATUS':
    $payment = loadMyPayment(isset($input->paymentId) ? $input->paymentId : '');
    if ($payment['STATUS'] == 'CREATED')
    {
      refreshSwishPayment($payment['PAYMENT_ID']);
    }
    $rows = paymentStatus($payment['PAYMENT_ID']);
    break;

  case 'SWISH_CANCEL':
    $payment = loadMyPayment(isset($input->paymentId) ? $input->paymentId : '');
    if ($payment['STATUS'] == 'CREATED')
    {
      swishCancelPaymentRequest($payment['PAYMENT_ID']);
      refreshSwishPayment($payment['PAYMENT_ID']);
    }
    $rows = paymentStatus($payment['PAYMENT_ID']);
    break;

  case 'OVERVIEW':
    $rows->canVerify = $isEconomy;
    $rows->swishEnabled = swishEnabled();
    $rows->batches = array();
    $batchIndex = array();
    $result = sqlQueryOrError("SELECT b.BATCH_ID, b.BATCH_TYPE, b.TITLE, b.MESSAGE_TEMPLATE, b.INVOICE_DATE, b.DUE_DATE, b.PERIOD_FROM, b.PERIOD_TO, " .
                              "  b.CRE_DATE, u.first_name, u.last_name " .
                              "FROM INVOICE_BATCHES b LEFT OUTER JOIN users u ON (b.CRE_BY_USER_ID = u.user_id) " .
                              "ORDER BY b.INVOICE_DATE DESC, b.BATCH_ID DESC");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->batchId = intval($row['BATCH_ID']);
      $x->batchType = $row['BATCH_TYPE'];
      $x->title = $row['TITLE'];
      $x->messageTemplate = $row['MESSAGE_TEMPLATE'];
      $x->invoiceDate = $row['INVOICE_DATE'];
      $x->dueDate = $row['DUE_DATE'];
      $x->periodFrom = $row['PERIOD_FROM'];
      $x->periodTo = $row['PERIOD_TO'];
      $x->creDate = $row['CRE_DATE'];
      $x->createdBy = trim($row['first_name'] . ' ' . $row['last_name']);
      $x->invoices = array();
      $batchIndex[$x->batchId] = count($rows->batches);
      array_push($rows->batches, $x);
    }
    \db\mysql_free_result($result);
    // Sorted on the last name and then the first name, a family name is "First Last" (the same as ResultsFees),
    // the name on the invoice when the recipient is removed
    $familyLastName = "SUBSTRING(sf.FAMILY_NAME, LOCATE(' ', sf.FAMILY_NAME) + 1)";
    $familyFirstName = "IF(LOCATE(' ', sf.FAMILY_NAME) > 0, SUBSTRING_INDEX(sf.FAMILY_NAME, ' ', 1), '')";
    foreach (loadInvoices($cINVOICE_SELECT .
                          "LEFT OUTER JOIN users su ON (i.USER_ID = su.user_id) " .
                          "LEFT OUTER JOIN RACE_COMPETITORS sc ON (i.COMPETITOR_ID = sc.COMPETITOR_ID) " .
                          "LEFT OUTER JOIN RACE_FAMILIES sf ON (i.FAMILY_ID = sf.FAMILY_ID) " .
                          "ORDER BY COALESCE(su.last_name, sc.LAST_NAME, " . $familyLastName . ", i.RECIPIENT_NAME), " .
                          "  COALESCE(su.first_name, sc.FIRST_NAME, " . $familyFirstName . ", ''), i.INVOICE_ID") as $invoice)
    {
      if (isset($batchIndex[$invoice->batchId]))
      {
        array_push($rows->batches[$batchIndex[$invoice->batchId]]->invoices, $invoice);
      }
    }
    break;

  case 'HISTORY':
    $rows->history = array();
    // h.* also before the last part of patch 2.8 is run (OLD_AMOUNT and NEW_AMOUNT)
    $result = sqlQueryOrError(sprintf("SELECT h.*, u.first_name, u.last_name " .
                                      "FROM INVOICE_HISTORY h LEFT OUTER JOIN users u ON (h.CHANGED_BY_USER_ID = u.user_id) " .
                                      "WHERE h.INVOICE_ID = %d ORDER BY h.CRE_DATE, h.HISTORY_ID", inputInt($input, 'invoiceId')));
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->oldStatus = $row['OLD_STATUS'];
      $x->newStatus = $row['NEW_STATUS'];
      $x->oldPaidAmount = is_null($row['OLD_PAID_AMOUNT']) ? null : invoiceMoney($row['OLD_PAID_AMOUNT']);
      $x->newPaidAmount = invoiceMoney($row['NEW_PAID_AMOUNT']);
      // The amount (without the invoice fee) changed by the economy responsible
      $x->oldAmount = isset($row['OLD_AMOUNT']) ? invoiceMoney($row['OLD_AMOUNT']) : null;
      $x->newAmount = isset($row['NEW_AMOUNT']) ? invoiceMoney($row['NEW_AMOUNT']) : null;
      $x->comment = $row['COMMENT'];
      $x->swishPaymentId = $row['SWISH_PAYMENT_ID'];
      $x->changedBy = is_null($row['CHANGED_BY_USER_ID']) ? null : trim($row['first_name'] . ' ' . $row['last_name']);
      $x->creDate = $row['CRE_DATE'];
      $x->eventDate = $row['EVENT_DATE'];
      array_push($rows->history, $x);
    }
    \db\mysql_free_result($result);
    $rows->payments = array();
    $result = sqlQueryOrError(sprintf("SELECT s.PAYMENT_ID, s.AMOUNT, s.STATUS, s.PAYMENT_REFERENCE, s.PAYER_ALIAS, s.ERROR_CODE, s.ERROR_MESSAGE, " .
                                      "  s.CRE_DATE, s.DATE_PAID, u.first_name, u.last_name " .
                                      "FROM SWISH_PAYMENTS s LEFT OUTER JOIN users u ON (s.USER_ID = u.user_id) " .
                                      "WHERE s.INVOICE_ID = %d ORDER BY s.CRE_DATE", inputInt($input, 'invoiceId')));
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->paymentId = $row['PAYMENT_ID'];
      $x->amount = invoiceMoney($row['AMOUNT']);
      $x->status = $row['STATUS'];
      $x->paymentReference = $row['PAYMENT_REFERENCE'];
      $x->payerAlias = $row['PAYER_ALIAS'];
      $x->errorCode = $row['ERROR_CODE'];
      $x->errorMessage = $row['ERROR_MESSAGE'];
      $x->creDate = $row['CRE_DATE'];
      $x->datePaid = $row['DATE_PAID'];
      $x->startedBy = trim($row['first_name'] . ' ' . $row['last_name']);
      array_push($rows->payments, $x);
    }
    \db\mysql_free_result($result);
    break;

  case 'RECIPIENTS':
    $rows->users = array();
    // The birthday of the linked competitor, for the amounts by age (null = unknown, "the others")
    $result = sqlQueryOrError("SELECT u.user_id, u.first_name, u.last_name, u.email, u.competitor_id, c.FAMILY_ID, c.BIRTHDAY " .
                              "FROM users u LEFT OUTER JOIN RACE_COMPETITORS c ON (u.competitor_id = c.COMPETITOR_ID) " .
                              "ORDER BY u.last_name, u.first_name");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->userId = intval($row['user_id']);
      $x->name = trim($row['first_name'] . ' ' . $row['last_name']);
      $x->email = $row['email'];
      $x->competitorId = is_null($row['competitor_id']) ? null : intval($row['competitor_id']);
      $x->familyId = is_null($row['FAMILY_ID']) ? null : intval($row['FAMILY_ID']);
      $x->birthday = invoiceBirthday($row['BIRTHDAY']);
      array_push($rows->users, $x);
    }
    \db\mysql_free_result($result);
    $rows->families = array();
    $result = sqlQueryOrError("SELECT f.FAMILY_ID, f.FAMILY_NAME, " .
                              "  GROUP_CONCAT(CONCAT(c.FIRST_NAME, ' ', c.LAST_NAME) ORDER BY c.BIRTHDAY SEPARATOR ', ') AS MEMBERS " .
                              "FROM RACE_FAMILIES f LEFT OUTER JOIN RACE_COMPETITORS c ON (f.FAMILY_ID = c.FAMILY_ID) " .
                              "GROUP BY f.FAMILY_ID, f.FAMILY_NAME ORDER BY f.FAMILY_NAME");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->familyId = intval($row['FAMILY_ID']);
      $x->familyName = $row['FAMILY_NAME'];
      $x->members = is_null($row['MEMBERS']) ? '' : $row['MEMBERS'];
      array_push($rows->families, $x);
    }
    \db\mysql_free_result($result);
    // The competitors in the families, also families without any user (the linked users are in users, competitorId)
    $rows->familyCompetitors = array();
    $result = sqlQueryOrError("SELECT COMPETITOR_ID, FIRST_NAME, LAST_NAME, FAMILY_ID, BIRTHDAY FROM RACE_COMPETITORS " .
                              "WHERE FAMILY_ID IS NOT NULL ORDER BY FAMILY_ID, BIRTHDAY");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->competitorId = intval($row['COMPETITOR_ID']);
      $x->name = trim($row['FIRST_NAME'] . ' ' . $row['LAST_NAME']);
      $x->familyId = intval($row['FAMILY_ID']);
      $x->birthday = invoiceBirthday($row['BIRTHDAY']);
      array_push($rows->familyCompetitors, $x);
    }
    \db\mysql_free_result($result);
    break;

  case 'EVENT_FEE_PERIODS':
    $rows->periods = array();
    $result = sqlQueryOrError("SELECT BATCH_ID, TITLE, PERIOD_FROM, PERIOD_TO FROM INVOICE_BATCHES " .
                              "WHERE BATCH_TYPE = 'EVENT_FEES' AND PERIOD_TO IS NOT NULL ORDER BY PERIOD_TO");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->batchId = intval($row['BATCH_ID']);
      $x->title = $row['TITLE'];
      $x->periodFrom = $row['PERIOD_FROM'];
      $x->periodTo = $row['PERIOD_TO'];
      array_push($rows->periods, $x);
    }
    \db\mysql_free_result($result);
    break;

  case 'CREATE':
    $batchType = isset($input->batchType) && $input->batchType === 'EVENT_FEES' ? 'EVENT_FEES' : 'GENERAL';
    $title = inputString($input, 'title', 128);
    $messageTemplate = inputString($input, 'messageTemplate', 128);
    $dueDate = inputDate($input, 'dueDate');
    $invoiceFee = inputMoney($input, 'invoiceFee', 0);
    $today = date('Y-m-d');
    if ($title == '' || $messageTemplate == '')
    {
      trigger_error('Rubrik och meddelande måste fyllas i.', E_USER_ERROR);
    }
    if (is_null($dueDate) || $dueDate < $today)
    {
      trigger_error('Förfallodatum måste vara idag eller senare.', E_USER_ERROR);
    }
    if ($invoiceFee < 0)
    {
      trigger_error('Fakturaavgiften kan inte vara negativ.', E_USER_ERROR);
    }
    $periodFrom = null;
    $periodTo = null;
    if ($batchType == 'EVENT_FEES')
    {
      $periodFrom = inputDate($input, 'periodFrom');
      $periodTo = inputDate($input, 'periodTo');
      if (is_null($periodFrom) || is_null($periodTo) || $periodFrom > $periodTo)
      {
        trigger_error('Perioden är felaktig.', E_USER_ERROR);
      }
      if ($periodTo > addDays($today, -2))
      {
        trigger_error('Perioden måste sluta senast ' . addDays($today, -2) . ' (minst två dagar sedan).', E_USER_ERROR);
      }
      // The period should start the day after the last invoiced period, an overlap or a gap is only a warning in the client
    }

    $recipients = array();
    $recipientKeys = array();
    if (isset($input->recipients) && is_array($input->recipients))
    {
      foreach ($input->recipients as $inputRecipient)
      {
        if (!is_object($inputRecipient))
        {
          continue;
        }
        $recipient = new stdClass();
        $recipient->userId = inputInt($inputRecipient, 'userId') > 0 ? inputInt($inputRecipient, 'userId') : null;
        $recipient->competitorId = inputInt($inputRecipient, 'competitorId') > 0 ? inputInt($inputRecipient, 'competitorId') : null;
        $recipient->familyId = inputInt($inputRecipient, 'familyId') > 0 ? inputInt($inputRecipient, 'familyId') : null;
        if ((is_null($recipient->userId) ? 0 : 1) + (is_null($recipient->competitorId) ? 0 : 1) + (is_null($recipient->familyId) ? 0 : 1) != 1)
        {
          trigger_error('En mottagare måste vara en användare, en löpare eller en familj.', E_USER_ERROR);
        }
        $key = (is_null($recipient->userId) ? '' : 'U' . $recipient->userId) . (is_null($recipient->competitorId) ? '' : 'C' . $recipient->competitorId) .
               (is_null($recipient->familyId) ? '' : 'F' . $recipient->familyId);
        if (isset($recipientKeys[$key]))
        {
          continue;
        }
        $recipientKeys[$key] = true;
        $recipient->name = recipientName($recipient);
        if (is_null($recipient->name))
        {
          trigger_error('Mottagaren finns inte (' . $key . ').', E_USER_ERROR);
        }
        // The message of the recipient when it is changed, otherwise from the template
        $recipient->message = inputString($inputRecipient, 'message', 128);
        if ($recipient->message == '')
        {
          $recipient->message = invoiceMessage($messageTemplate, $recipient->name);
        }
        $recipient->amount = inputMoney($inputRecipient, 'amount', -1);
        if ($recipient->amount < 0)
        {
          trigger_error('Beloppet saknas för ' . $recipient->name . '.', E_USER_ERROR);
        }
        $recipient->rows = array();
        if (isset($inputRecipient->rows) && is_array($inputRecipient->rows))
        {
          foreach ($inputRecipient->rows as $inputRow)
          {
            if (is_object($inputRow) && inputString($inputRow, 'description', 255) != '')
            {
              array_push($recipient->rows, $inputRow);
            }
          }
        }
        array_push($recipients, $recipient);
      }
    }
    if (count($recipients) == 0)
    {
      trigger_error('Välj minst en mottagare.', E_USER_ERROR);
    }

    sqlQueryOrError(sprintf("INSERT INTO INVOICE_BATCHES (BATCH_TYPE, TITLE, MESSAGE_TEMPLATE, INVOICE_DATE, DUE_DATE, PERIOD_FROM, PERIOD_TO, CRE_BY_USER_ID, CRE_DATE) " .
                            "VALUES ('%s', '%s', '%s', CURDATE(), '%s', %s, %s, %d, NOW())",
                            $batchType,
                            \db\mysql_real_escape_string($title),
                            \db\mysql_real_escape_string($messageTemplate),
                            $dueDate,
                            is_null($periodFrom) ? 'NULL' : "'" . $periodFrom . "'",
                            is_null($periodTo) ? 'NULL' : "'" . $periodTo . "'",
                            $user_id));
    $batchId = \db\mysql_insert_id();
    foreach ($recipients as $recipient)
    {
      sqlQueryOrError(sprintf("INSERT INTO INVOICES (BATCH_ID, USER_ID, COMPETITOR_ID, FAMILY_ID, RECIPIENT_NAME, MESSAGE, AMOUNT, INVOICE_FEE, STATUS, PAID_AMOUNT) " .
                              "VALUES (%d, %s, %s, %s, '%s', '%s', %s, %s, 'UNPAID', 0)",
                              $batchId,
                              is_null($recipient->userId) ? 'NULL' : $recipient->userId,
                              is_null($recipient->competitorId) ? 'NULL' : $recipient->competitorId,
                              is_null($recipient->familyId) ? 'NULL' : $recipient->familyId,
                              \db\mysql_real_escape_string($recipient->name),
                              \db\mysql_real_escape_string($recipient->message),
                              moneyString($recipient->amount),
                              moneyString($invoiceFee)));
      $invoiceId = \db\mysql_insert_id();
      foreach ($recipient->rows as $sortOrder => $inputRow)
      {
        sqlQueryOrError(sprintf("INSERT INTO INVOICE_ROWS (INVOICE_ID, SORT_ORDER, DESCRIPTION, NUMBER_OF, TOTAL_FEE, AMOUNT) VALUES (%d, %d, '%s', %d, %s, %s)",
                                $invoiceId,
                                $sortOrder,
                                \db\mysql_real_escape_string(inputString($inputRow, 'description', 255)),
                                inputInt($inputRow, 'numberOf', 1),
                                moneyString(inputMoney($inputRow, 'totalFee', 0)),
                                moneyString(inputMoney($inputRow, 'amount', 0))));
      }
      addInvoiceHistory($invoiceId, null, 'UNPAID', null, 0, null, null, $user_id);
    }
    $rows->batchId = $batchId;
    $rows->numberOfInvoices = count($recipients);
    break;

  case 'SET_STATUS':
    // amount is what is paid now (negative = paid back), null = the amount the status gives for each invoice
    // (paid: what is left, unpaid: back all that is paid, refunded: all that is paid). The date is required,
    // the date of the payment, the refund, the cancellation or the change of the status.
    $status = isset($input->status) && is_string($input->status) ? $input->status : '';
    if (!in_array($status, array('PAID', 'PARTLY_PAID', 'OVERPAID', 'REFUNDED', 'UNPAID', 'CANCELLED'), true))
    {
      trigger_error('Felaktig status.', E_USER_ERROR);
    }
    $invoiceIds = inputIds($input, 'invoiceIds');
    $amount = inputMoney($input, 'amount');
    $comment = inputString($input, 'comment', 255);
    $eventDate = inputDate($input, 'date');
    if (count($invoiceIds) == 0)
    {
      trigger_error('Välj minst en faktura.', E_USER_ERROR);
    }
    if (is_null($eventDate))
    {
      trigger_error('Datumet saknas.', E_USER_ERROR);
    }
    if ($eventDate > date('Y-m-d'))
    {
      trigger_error('Datumet kan inte vara i framtiden.', E_USER_ERROR);
    }
    if (($status == 'PARTLY_PAID' || $status == 'OVERPAID') && (is_null($amount) || count($invoiceIds) > 1))
    {
      trigger_error('Delbetald och överbetald kräver ett belopp och kan bara sättas på en faktura i taget.', E_USER_ERROR);
    }
    if (!is_null($amount) && count($invoiceIds) > 1)
    {
      trigger_error('Ett belopp kan bara anges för en faktura i taget.', E_USER_ERROR);
    }
    foreach ($invoiceIds as $invoiceId)
    {
      $invoice = sqlFirstRow(sprintf("SELECT INVOICE_ID, RECIPIENT_NAME, STATUS, AMOUNT, INVOICE_FEE, PAID_AMOUNT FROM INVOICES WHERE INVOICE_ID = %d FOR UPDATE", $invoiceId));
      if (is_null($invoice))
      {
        trigger_error('Fakturan ' . $invoiceId . ' finns inte.', E_USER_ERROR);
      }
      $name = 'Faktura ' . $invoiceId . ' (' . $invoice['RECIPIENT_NAME'] . '): ';
      $total = invoiceMoney(invoiceMoney($invoice['AMOUNT']) + invoiceMoney($invoice['INVOICE_FEE']));
      $oldPaid = invoiceMoney($invoice['PAID_AMOUNT']);
      $left = invoiceMoney($total - $oldPaid);
      $oldStatus = $invoice['STATUS'] == 'UNPAID' && $oldPaid > 0 ? 'PARTLY_PAID' : $invoice['STATUS'];
      if (!in_array($status, invoiceAllowedStatuses($oldStatus, $oldPaid), true))
      {
        trigger_error($name . 'statusen kan inte ändras från ' . invoiceStatusName($oldStatus) . ' till ' . invoiceStatusName($status) . '.', E_USER_ERROR);
      }
      switch ($status)
      {
        case 'PAID':
          // What is left, negative for an overpaid invoice (the overpaid part is paid back)
          if (!is_null($amount) && $amount != $left)
          {
            trigger_error($name . 'betald måste vara det som återstår, ' . moneyString($left) . ' kr.', E_USER_ERROR);
          }
          $payment = $left;
          $newStatus = 'PAID';
          break;
        case 'PARTLY_PAID':
          if ($amount <= 0 || $amount >= $left)
          {
            trigger_error($name . 'delbetalt belopp måste vara mer än 0 och mindre än ' . moneyString($left) . ' kr.', E_USER_ERROR);
          }
          $payment = $amount;
          $newStatus = 'UNPAID';
          break;
        case 'OVERPAID':
          if ($amount <= $left)
          {
            trigger_error($name . 'överbetalt belopp måste vara mer än ' . moneyString($left) . ' kr.', E_USER_ERROR);
          }
          $payment = $amount;
          $newStatus = 'OVERPAID';
          break;
        case 'REFUNDED':
          $payment = is_null($amount) ? -$oldPaid : $amount;
          if ($payment >= 0 || $payment < -$oldPaid)
          {
            trigger_error($name . 'återbetalt belopp måste vara negativt och högst ' . moneyString($oldPaid) . ' kr.', E_USER_ERROR);
          }
          $newStatus = 'REFUNDED';
          break;
        case 'UNPAID':
          // Back to unpaid takes back all that is paid
          if (!is_null($amount) && $amount != -$oldPaid)
          {
            trigger_error($name . 'ej betald måste ta tillbaka allt betalt, ' . moneyString(-$oldPaid) . ' kr.', E_USER_ERROR);
          }
          $payment = -$oldPaid;
          $newStatus = 'UNPAID';
          break;
        default:
          $payment = 0;
          $newStatus = 'CANCELLED';
          break;
      }
      $newPaid = invoiceMoney($oldPaid + $payment);
      // A payment gets the date, nothing paid has no date, a refund keeps the date of the payment
      $paidDateSql = $newPaid <= 0 ? "NULL" : ($payment > 0 ? ($eventDate == date('Y-m-d') ? "NOW()" : "'" . $eventDate . "'") : "PAID_DATE");
      // The mark of the member as handled is checked now, it is still in the history
      sqlQueryOrError(sprintf("UPDATE INVOICES SET STATUS = '%s', PAID_AMOUNT = %s, PAID_DATE = %s, MEMBER_HANDLED_DATE = NULL, " .
                              "MEMBER_HANDLED_COMMENT = NULL, MEMBER_HANDLED_BY_USER_ID = NULL, MEMBER_HANDLED_TIME = NULL WHERE INVOICE_ID = %d",
                              $newStatus,
                              moneyString($newPaid),
                              $paidDateSql,
                              $invoiceId));
      addInvoiceHistory($invoiceId, $invoice['STATUS'], $newStatus, $oldPaid, $newPaid, $comment, null, $user_id, $eventDate);
    }
    $rows->invoices = loadInvoices($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ")");
    break;

  case 'SET_AMOUNT':
    // The new amount (without the invoice fee) of one or several invoices, saved in the history. The status follows
    // what is paid (paid, unpaid with a part paid or overpaid). Not a cancelled or refunded invoice.
    $invoiceIds = inputIds($input, 'invoiceIds');
    $amount = inputMoney($input, 'amount');
    $comment = inputString($input, 'comment', 255);
    if (count($invoiceIds) == 0)
    {
      trigger_error('Välj minst en faktura.', E_USER_ERROR);
    }
    if (is_null($amount) || $amount < 0)
    {
      trigger_error('Beloppet måste vara 0 eller mer.', E_USER_ERROR);
    }
    // Nothing is changed without the history of the amount
    if (is_null(sqlFirstRow("SHOW COLUMNS FROM INVOICE_HISTORY LIKE 'NEW_AMOUNT'")))
    {
      trigger_error('Databasen saknar historiken för belopp, kör sista delen av sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    foreach ($invoiceIds as $invoiceId)
    {
      $invoice = sqlFirstRow(sprintf("SELECT INVOICE_ID, RECIPIENT_NAME, STATUS, AMOUNT, INVOICE_FEE, PAID_AMOUNT FROM INVOICES WHERE INVOICE_ID = %d FOR UPDATE", $invoiceId));
      if (is_null($invoice))
      {
        trigger_error('Fakturan ' . $invoiceId . ' finns inte.', E_USER_ERROR);
      }
      if ($invoice['STATUS'] == 'CANCELLED' || $invoice['STATUS'] == 'REFUNDED')
      {
        trigger_error('Faktura ' . $invoiceId . ' (' . $invoice['RECIPIENT_NAME'] . ') är ' . invoiceStatusName($invoice['STATUS']) .
                      ', beloppet kan inte ändras.', E_USER_ERROR);
      }
      $oldAmount = invoiceMoney($invoice['AMOUNT']);
      if ($oldAmount == $amount)
      {
        continue;
      }
      $paid = invoiceMoney($invoice['PAID_AMOUNT']);
      $newStatus = invoiceStatusFromPaid($invoice['STATUS'], invoiceMoney($amount + invoiceMoney($invoice['INVOICE_FEE'])), $paid);
      sqlQueryOrError(sprintf("UPDATE INVOICES SET AMOUNT = %s, STATUS = '%s' WHERE INVOICE_ID = %d", moneyString($amount), $newStatus, $invoiceId));
      addInvoiceHistory($invoiceId, $invoice['STATUS'], $newStatus, $paid, $paid,
                        $comment != '' ? $comment : 'Beloppet ändrat från ' . moneyString($oldAmount) . ' till ' . moneyString($amount) . ' kr',
                        null, $user_id, null, $oldAmount, $amount);
    }
    $rows->invoices = loadInvoices($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ")");
    break;

  case 'REMIND':
    $invoiceIds = inputIds($input, 'invoiceIds');
    if (count($invoiceIds) == 0)
    {
      trigger_error('Välj minst en faktura.', E_USER_ERROR);
    }
    $rows->reminders = array();
    // Not the invoices the member has marked as handled (paid or a payment registered in the bank)
    $result = sqlQueryOrError($cINVOICE_SELECT . "WHERE i.STATUS = 'UNPAID' AND i.MEMBER_HANDLED_DATE IS NULL AND i.INVOICE_ID IN (" .
                              implode(',', $invoiceIds) . ")");
    $invoices = array();
    while ($row = \db\mysql_fetch_assoc($result))
    {
      array_push($invoices, $row);
    }
    \db\mysql_free_result($result);
    $payment = inputPayment($input);
    $sender = senderName();
    foreach ($invoices as $invoice)
    {
      $sentTo = sendInvoiceMail($invoice, 'REMINDER', $payment, $sender);
      if (count($sentTo) > 0)
      {
        sqlQueryOrError(sprintf("UPDATE INVOICES SET REMINDERS = REMINDERS + 1, LAST_REMINDER_DATE = NOW() WHERE INVOICE_ID = %d", $invoice['INVOICE_ID']));
      }
      $x = new stdClass();
      $x->invoiceId = intval($invoice['INVOICE_ID']);
      $x->recipientName = $invoice['RECIPIENT_NAME'];
      $x->sentTo = $sentTo;
      array_push($rows->reminders, $x);
    }
    $rows->invoices = loadInvoices($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ")");
    break;

  case 'SEND_INVOICES':
    // The invoice by email (the template INVOICE), only unpaid ones (also the ones marked as handled by the member)
    $invoiceIds = inputIds($input, 'invoiceIds');
    if (count($invoiceIds) == 0)
    {
      trigger_error('Välj minst en faktura.', E_USER_ERROR);
    }
    $rows->sent = array();
    $result = sqlQueryOrError($cINVOICE_SELECT . "WHERE i.STATUS = 'UNPAID' AND i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ")");
    $invoices = array();
    while ($row = \db\mysql_fetch_assoc($result))
    {
      array_push($invoices, $row);
    }
    \db\mysql_free_result($result);
    $payment = inputPayment($input);
    $sender = senderName();
    foreach ($invoices as $invoice)
    {
      $sentTo = sendInvoiceMail($invoice, 'INVOICE', $payment, $sender);
      if (count($sentTo) > 0 && $cINVOICE_EMAIL_SENT)
      {
        sqlQueryOrError(sprintf("UPDATE INVOICES SET EMAIL_SENT_DATE = NOW() WHERE INVOICE_ID = %d", $invoice['INVOICE_ID']));
      }
      $x = new stdClass();
      $x->invoiceId = intval($invoice['INVOICE_ID']);
      $x->recipientName = $invoice['RECIPIENT_NAME'];
      $x->sentTo = $sentTo;
      array_push($rows->sent, $x);
    }
    $rows->invoices = loadInvoices($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ")");
    break;

  case 'MAIL_TEMPLATES':
    $rows->templates = invoiceMailTemplates();
    $rows->defaults = invoiceMailDefaults();
    $rows->fields = array();
    foreach (invoiceMailFieldNames() as $sv => $en)
    {
      $field = new stdClass();
      $field->sv = $sv;
      $field->en = $en;
      array_push($rows->fields, $field);
    }
    // Without CLUB_SETTINGS (patch 2.7) the defaults are used and nothing can be saved
    $rows->canSave = $isEconomy && invoiceMailSettingsExist();
    $rows->emailSentColumn = $cINVOICE_EMAIL_SENT;
    break;

  case 'SAVE_MAIL_TEMPLATES':
    // A template that is the same as the default isn't saved (it follows the default)
    $defaults = invoiceMailDefaults();
    $templates = array();
    foreach (invoiceMailTypes() as $type)
    {
      $template = isset($input->templates) && is_object($input->templates) && isset($input->templates->$type) ?
                  inputMailTemplate($input->templates->$type) : null;
      if (!is_null($template) && ($template['subject'] != $defaults[$type]['subject'] || trim($template['body']) != trim($defaults[$type]['body'])))
      {
        $templates[$type] = $template;
      }
    }
    saveInvoiceMailTemplates($templates, $user_id);
    $rows->templates = invoiceMailTemplates();
    break;

  case 'MAIL_TEXTS':
    // The mails as they are sent (template: the one being edited, not saved), also for the invoices without email
    $type = isset($input->type) && in_array($input->type, invoiceMailTypes(), true) ? $input->type : 'INVOICE';
    $invoiceIds = inputIds($input, 'invoiceIds');
    if (count($invoiceIds) == 0 || count($invoiceIds) > 1000)
    {
      trigger_error('Välj mellan 1 och 1000 fakturor.', E_USER_ERROR);
    }
    $template = isset($input->template) ? inputMailTemplate($input->template) : null;
    $payment = inputPayment($input);
    $sender = senderName();
    $emails = invoiceEmailsOf($invoiceIds);
    $rows->mails = array();
    $result = sqlQueryOrError($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', $invoiceIds) . ") ORDER BY i.RECIPIENT_NAME");
    $invoices = array();
    while ($row = \db\mysql_fetch_assoc($result))
    {
      array_push($invoices, $row);
    }
    \db\mysql_free_result($result);
    foreach ($invoices as $invoice)
    {
      $mail = invoiceMailText($invoice, $type, $payment, $sender, $template);
      $mail->invoiceId = intval($invoice['INVOICE_ID']);
      $mail->emails = isset($emails[$mail->invoiceId]) ? $emails[$mail->invoiceId] : array();
      array_push($rows->mails, $mail);
    }
    break;

  case 'DELETE_INVOICE':
    // invoiceIds (several) or invoiceId, nothing is deleted if one of them has a payment
    $invoiceIds = inputIds($input, 'invoiceIds');
    if (count($invoiceIds) == 0 && inputInt($input, 'invoiceId') > 0)
    {
      $invoiceIds = array(inputInt($input, 'invoiceId'));
    }
    if (count($invoiceIds) == 0)
    {
      trigger_error('Välj minst en faktura.', E_USER_ERROR);
    }
    $idList = implode(',', $invoiceIds);
    $batchIds = array();
    $numberOfInvoices = 0;
    $result = sqlQueryOrError("SELECT INVOICE_ID, BATCH_ID FROM INVOICES WHERE INVOICE_ID IN (" . $idList . ") FOR UPDATE");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $numberOfInvoices++;
      $batchIds[intval($row['BATCH_ID'])] = intval($row['BATCH_ID']);
    }
    \db\mysql_free_result($result);
    if ($numberOfInvoices != count($invoiceIds))
    {
      trigger_error('Fakturan finns inte.', E_USER_ERROR);
    }
    assertNothingPaid("i.INVOICE_ID IN (" . $idList . ")");
    sqlQueryOrError("DELETE FROM INVOICES WHERE INVOICE_ID IN (" . $idList . ")");
    // The batch goes too when its last invoice is deleted
    sqlQueryOrError("DELETE FROM INVOICE_BATCHES WHERE BATCH_ID IN (" . implode(',', $batchIds) . ") " .
                    "AND NOT EXISTS (SELECT 1 FROM INVOICES i WHERE i.BATCH_ID = INVOICE_BATCHES.BATCH_ID)");
    $rows->deleted = true;
    break;

  case 'PAYMENT_IMPORT_INFO':
    // Nothing of an export is saved, the payments already registered are found in the history of the invoices
    $rows->payersMissing = !invoicePayersTableExists();
    $rows->payers = array();
    if (!$rows->payersMissing)
    {
      // The name of the recipient as in recipientName
      $result = sqlQueryOrError("SELECT p.PAYER_ID, p.PAYER_NAME, p.USER_ID, p.COMPETITOR_ID, p.FAMILY_ID, p.CRE_DATE, " .
                                "  u.first_name, u.last_name, c.FIRST_NAME AS C_FIRST_NAME, c.LAST_NAME AS C_LAST_NAME, f.FAMILY_NAME " .
                                "FROM INVOICE_PAYERS p LEFT OUTER JOIN users u ON (p.USER_ID = u.user_id) " .
                                "  LEFT OUTER JOIN RACE_COMPETITORS c ON (p.COMPETITOR_ID = c.COMPETITOR_ID) " .
                                "  LEFT OUTER JOIN RACE_FAMILIES f ON (p.FAMILY_ID = f.FAMILY_ID) " .
                                "ORDER BY p.PAYER_NAME, p.PAYER_ID");
      while ($row = \db\mysql_fetch_assoc($result))
      {
        $x = new stdClass();
        $x->payerId = intval($row['PAYER_ID']);
        $x->payerName = $row['PAYER_NAME'];
        $x->userId = is_null($row['USER_ID']) ? null : intval($row['USER_ID']);
        $x->competitorId = is_null($row['COMPETITOR_ID']) ? null : intval($row['COMPETITOR_ID']);
        $x->familyId = is_null($row['FAMILY_ID']) ? null : intval($row['FAMILY_ID']);
        $x->recipientName = !is_null($x->userId) ? trim($row['first_name'] . ' ' . $row['last_name']) :
                            (!is_null($x->competitorId) ? trim($row['C_FIRST_NAME'] . ' ' . $row['C_LAST_NAME']) : trim($row['FAMILY_NAME']));
        $x->creDate = $row['CRE_DATE'];
        array_push($rows->payers, $x);
      }
      \db\mysql_free_result($result);
    }
    // Every change of what is paid, also by hand or with Swish (the voucher only from the bookkeeping)
    $rows->registered = array();
    $result = sqlQueryOrError("SELECT h.INVOICE_ID, h.EVENT_DATE, h.OLD_PAID_AMOUNT, h.NEW_PAID_AMOUNT, h.COMMENT, i.RECIPIENT_NAME " .
                              "FROM INVOICE_HISTORY h INNER JOIN INVOICES i ON (h.INVOICE_ID = i.INVOICE_ID) " .
                              "WHERE h.OLD_PAID_AMOUNT IS NOT NULL AND h.NEW_PAID_AMOUNT <> h.OLD_PAID_AMOUNT " .
                              "  AND h.EVENT_DATE >= DATE_SUB(CURDATE(), INTERVAL 3 YEAR)");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $x = new stdClass();
      $x->invoiceId = intval($row['INVOICE_ID']);
      $x->recipientName = $row['RECIPIENT_NAME'];
      $x->date = $row['EVENT_DATE'];
      $x->amount = invoiceMoney(invoiceMoney($row['NEW_PAID_AMOUNT']) - invoiceMoney($row['OLD_PAID_AMOUNT']));
      $x->comment = $row['COMMENT'];
      array_push($rows->registered, $x);
    }
    \db\mysql_free_result($result);
    break;

  case 'REGISTER_PAYMENTS':
    // The payments of each invoice are added to what is paid, the payments first and then the corrections (negative,
    // e.g. moved to another account), what is paid can't be negative. Each one is saved in the history of the invoice
    // with the voucher, nothing else of the export is saved. A payment already in the history (the same invoice, date,
    // amount and voucher, as many times as before) is skipped. Everything or nothing is saved.
    $source = isset($input->source) && is_string($input->source) && isset($cPAYMENT_SOURCES[$input->source]) ? $input->source : 'OTHER';
    $today = date('Y-m-d');
    $byInvoice = array();
    $occurrences = array();
    $rows->skipped = 0;
    if (isset($input->payments) && is_array($input->payments))
    {
      foreach ($input->payments as $index => $inputPayment)
      {
        $payment = new stdClass();
        $payment->invoiceId = is_object($inputPayment) ? inputInt($inputPayment, 'invoiceId') : 0;
        $payment->amount = is_object($inputPayment) ? inputMoney($inputPayment, 'amount') : null;
        $payment->date = is_object($inputPayment) ? inputDate($inputPayment, 'date') : null;
        if ($payment->invoiceId <= 0 || is_null($payment->amount) || $payment->amount == 0 || is_null($payment->date))
        {
          trigger_error('Betalning ' . ($index + 1) . ' är felaktig (faktura, belopp eller datum saknas).', E_USER_ERROR);
        }
        if ($payment->date > $today)
        {
          trigger_error('Betalning ' . ($index + 1) . ' har ett datum i framtiden.', E_USER_ERROR);
        }
        // No ":" in the voucher, it ends the voucher in the comment
        $payment->voucher = str_replace(':', '', inputString($inputPayment, 'voucher', 32));
        $payment->payer = inputString($inputPayment, 'payer', 128);
        if ($payment->voucher != '')
        {
          // The same payment as many times as it is in the history is already registered
          $key = $payment->invoiceId . '|' . $payment->date . '|' . moneyString($payment->amount) . '|' . $payment->voucher;
          $occurrence = isset($occurrences[$key]) ? $occurrences[$key] : 0;
          $occurrences[$key] = $occurrence + 1;
          $like = str_replace(array('\\', '%', '_'), array('\\\\', '\\%', '\\_'), $payment->voucher);
          $before = sqlFirstRow(sprintf("SELECT COUNT(*) AS number_of FROM INVOICE_HISTORY WHERE INVOICE_ID = %d AND EVENT_DATE = '%s' " .
                                        "AND OLD_PAID_AMOUNT IS NOT NULL AND ROUND(NEW_PAID_AMOUNT - OLD_PAID_AMOUNT, 2) = %s AND COMMENT LIKE '%s'",
                                        $payment->invoiceId,
                                        $payment->date,
                                        moneyString($payment->amount),
                                        \db\mysql_real_escape_string('% ver ' . $like . ':%')));
          if ($occurrence < intval($before['number_of']))
          {
            $rows->skipped++;
            continue;
          }
        }
        $byInvoice[$payment->invoiceId][] = $payment;
      }
    }
    $rows->registered = 0;
    foreach ($byInvoice as $invoiceId => $payments)
    {
      $invoice = sqlFirstRow(sprintf("SELECT INVOICE_ID, RECIPIENT_NAME, STATUS, AMOUNT, INVOICE_FEE, PAID_AMOUNT, PAID_DATE FROM INVOICES WHERE INVOICE_ID = %d FOR UPDATE", $invoiceId));
      if (is_null($invoice))
      {
        trigger_error('Fakturan ' . $invoiceId . ' finns inte.', E_USER_ERROR);
      }
      $name = 'Faktura ' . $invoiceId . ' (' . $invoice['RECIPIENT_NAME'] . ')';
      if ($invoice['STATUS'] == 'CANCELLED' || $invoice['STATUS'] == 'REFUNDED')
      {
        trigger_error($name . ' är ' . invoiceStatusName($invoice['STATUS']) . ', betalningen kan inte registreras.', E_USER_ERROR);
      }
      // The payments first, the corrections after them, each by the date
      usort($payments, function ($a, $b)
      {
        if (($a->amount > 0) != ($b->amount > 0))
        {
          return $a->amount > 0 ? -1 : 1;
        }
        return strcmp($a->date, $b->date);
      });
      $total = invoiceMoney(invoiceMoney($invoice['AMOUNT']) + invoiceMoney($invoice['INVOICE_FEE']));
      $status = $invoice['STATUS'];
      $paid = invoiceMoney($invoice['PAID_AMOUNT']);
      $paidDate = is_null($invoice['PAID_DATE']) ? null : substr($invoice['PAID_DATE'], 0, 10);
      foreach ($payments as $payment)
      {
        $oldStatus = $status;
        $oldPaid = $paid;
        $paid = invoiceMoney($paid + $payment->amount);
        if ($paid < 0)
        {
          trigger_error($name . ': rättelsen ' . moneyString($payment->amount) . ' kr (' . $payment->date . ') är mer än det som är betalt, ' .
                        moneyString($oldPaid) . ' kr.', E_USER_ERROR);
        }
        $status = invoiceStatusFromPaid($status, $total, $paid);
        if ($payment->amount > 0 && (is_null($paidDate) || $payment->date > $paidDate))
        {
          $paidDate = $payment->date;
        }
        addInvoiceHistory($invoiceId, $oldStatus, $status, $oldPaid, $paid, paymentImportComment($source, $payment->voucher, $payment->payer),
                          null, $user_id, $payment->date);
        $rows->registered++;
      }
      // The mark of the member as handled is checked now, it is still in the history (as SET_STATUS)
      sqlQueryOrError(sprintf("UPDATE INVOICES SET STATUS = '%s', PAID_AMOUNT = %s, PAID_DATE = %s, MEMBER_HANDLED_DATE = NULL, " .
                              "MEMBER_HANDLED_COMMENT = NULL, MEMBER_HANDLED_BY_USER_ID = NULL, MEMBER_HANDLED_TIME = NULL WHERE INVOICE_ID = %d",
                              $status,
                              moneyString($paid),
                              $paid <= 0 || is_null($paidDate) ? "NULL" : "'" . $paidDate . "'",
                              $invoiceId));
    }
    // A payer outside the family of the recipient, found by its name next time (not without the table)
    $rows->savedPayers = 0;
    if (isset($input->payers) && is_array($input->payers) && invoicePayersTableExists())
    {
      foreach ($input->payers as $inputPayer)
      {
        if (!is_object($inputPayer))
        {
          continue;
        }
        $payerName = inputString($inputPayer, 'payerName', 128);
        $userId = inputInt($inputPayer, 'userId');
        $competitorId = inputInt($inputPayer, 'competitorId');
        $familyId = inputInt($inputPayer, 'familyId');
        if ($payerName == '' || ($userId > 0 ? 1 : 0) + ($competitorId > 0 ? 1 : 0) + ($familyId > 0 ? 1 : 0) != 1)
        {
          continue;
        }
        $where = sprintf("PAYER_NAME = '%s' AND USER_ID %s AND COMPETITOR_ID %s AND FAMILY_ID %s",
                         \db\mysql_real_escape_string($payerName),
                         $userId > 0 ? '= ' . $userId : 'IS NULL',
                         $competitorId > 0 ? '= ' . $competitorId : 'IS NULL',
                         $familyId > 0 ? '= ' . $familyId : 'IS NULL');
        if (is_null(sqlFirstRow("SELECT PAYER_ID FROM INVOICE_PAYERS WHERE " . $where)))
        {
          sqlQueryOrError(sprintf("INSERT INTO INVOICE_PAYERS (PAYER_NAME, USER_ID, COMPETITOR_ID, FAMILY_ID, CRE_BY_USER_ID, CRE_DATE) VALUES ('%s', %s, %s, %s, %d, NOW())",
                                  \db\mysql_real_escape_string($payerName),
                                  $userId > 0 ? $userId : 'NULL',
                                  $competitorId > 0 ? $competitorId : 'NULL',
                                  $familyId > 0 ? $familyId : 'NULL',
                                  $user_id));
          $rows->savedPayers++;
        }
      }
    }
    $rows->invoices = count($byInvoice) == 0 ? array() :
                      loadInvoices($cINVOICE_SELECT . "WHERE i.INVOICE_ID IN (" . implode(',', array_map('intval', array_keys($byInvoice))) . ")");
    break;

  case 'DELETE_PAYER':
    if (!invoicePayersTableExists())
    {
      trigger_error('Databasen saknar tabellen för avvikande betalare, kör sista delen av sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    sqlQueryOrError(sprintf("DELETE FROM INVOICE_PAYERS WHERE PAYER_ID = %d", inputInt($input, 'payerId')));
    $rows->deleted = true;
    break;

  default:
    trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}

CloseDatabase();

header("Content-Type: application/json");
ini_set('precision', 20);
ini_set('serialize_precision', 14);
echo json_encode($rows);
?>
