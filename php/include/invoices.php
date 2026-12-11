<?php
//############################################################
//# File:    invoices.php                                    #
//# Created: 2026-11-17                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# Invoices paid with Swish (Swish Handel, the Swish        #
//# Commerce API), see README "Invoices and Swish".          #
//# An invoice goes to a user, a competitor or a family.     #
//# A user sees (and can pay) the invoices of the whole      #
//# family: to the user, to the competitor linked to the     #
//# user, to the family of that competitor, and to the other #
//# competitors in the family and their users.               #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-17  PatSjo  Initial version                      #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/functions.php");
if (file_exists($_SERVER["DOCUMENT_ROOT"] . "/include/swishKeys.php"))
{
  include_once($_SERVER["DOCUMENT_ROOT"] . "/include/swishKeys.php");
}

$cINVOICE_STATUSES = array('UNPAID', 'PAID', 'OVERPAID', 'CANCELLED', 'REFUNDED');
// A payment request at Swish expires after 3 minutes
$cSWISH_EXPIRE_SECONDS = 180;

function invoiceSetting($iFunction)
{
  return function_exists($iFunction) ? trim(call_user_func($iFunction)) : '';
}

function swishEnabled()
{
  return invoiceSetting('GetSwishPayeeAlias') != '' && invoiceSetting('GetSwishCertificateFile') != '' &&
         invoiceSetting('GetSwishCallbackUrl') != '' && function_exists('curl_init');
}

// The SQL condition (on the alias i for INVOICES) for the invoices the user can see and pay, the invoices of the
// whole family: to the user, the linked competitor, the family, and the other competitors in the family and their users
function myInvoicesWhere($iUserId)
{
  $userId = intval($iUserId);
  $myCompetitor = "SELECT u.competitor_id FROM users u WHERE u.user_id = " . $userId . " AND u.competitor_id IS NOT NULL";
  $myFamily = "SELECT c.FAMILY_ID FROM users u INNER JOIN RACE_COMPETITORS c ON (u.competitor_id = c.COMPETITOR_ID) " .
              "WHERE u.user_id = " . $userId . " AND c.FAMILY_ID IS NOT NULL";
  $familyCompetitors = "SELECT fc.COMPETITOR_ID FROM RACE_COMPETITORS fc WHERE fc.FAMILY_ID IN (" . $myFamily . ")";
  return "(i.USER_ID = " . $userId .
         " OR i.COMPETITOR_ID IN (" . $myCompetitor . ")" .
         " OR i.FAMILY_ID IN (" . $myFamily . ")" .
         " OR i.COMPETITOR_ID IN (" . $familyCompetitors . ")" .
         " OR i.USER_ID IN (SELECT fu.user_id FROM users fu WHERE fu.competitor_id IN (" . $familyCompetitors . ")))";
}

// The number of unpaid and overdue invoices of the user and the first due date of the unpaid ones (the web
// colours the badge by it), 0 and null when the invoice tables are missing (the patch isn't run), so the login still works
function myInvoiceCounts($iUserId)
{
  $counts = new stdClass();
  $counts->unpaid = 0;
  $counts->overdue = 0;
  $counts->nextDueDate = null;
  if (intval($iUserId) <= 0)
  {
    return $counts;
  }
  $sql = "SELECT COUNT(*) AS unpaid, SUM(CASE WHEN b.DUE_DATE < CURDATE() THEN 1 ELSE 0 END) AS overdue, " .
         "MIN(b.DUE_DATE) AS next_due_date " .
         "FROM INVOICES i INNER JOIN INVOICE_BATCHES b ON (i.BATCH_ID = b.BATCH_ID) " .
         "WHERE i.STATUS = 'UNPAID' AND " . myInvoicesWhere($iUserId);
  try
  {
    // Not the invoices the member has marked as handled (paid or a payment registered in the bank), all of them
    // when the column is missing (the patch isn't run)
    $result = false;
    try
    {
      $result = \db\mysql_query($sql . " AND i.MEMBER_HANDLED_DATE IS NULL");
    }
    catch (\Throwable $e)
    {
      $result = false;
    }
    if (!$result)
    {
      $result = \db\mysql_query($sql);
    }
    if ($result)
    {
      $row = \db\mysql_fetch_assoc($result);
      $counts->unpaid = intval($row['unpaid']);
      $counts->overdue = intval($row['overdue']);
      $counts->nextDueDate = $row['next_due_date'];
      \db\mysql_free_result($result);
    }
  }
  catch (\Throwable $e)
  {
    // The invoice tables are missing
  }
  return $counts;
}

// A quoted SQL string, NULL when empty
function invoiceSqlString($iValue)
{
  return is_null($iValue) || strlen($iValue) == 0 ? 'NULL' : "'" . \db\mysql_real_escape_string($iValue) . "'";
}

function invoiceMoney($iValue)
{
  return round(floatval($iValue), 2);
}

// Öresavrundning: at most this much left or paid too much is paid (the same as INVOICE_ROUNDING in ImportPaymentsModal.tsx).
// A function, not a global, the file may be included inside a function.
function invoiceRounding()
{
  return 0.5;
}

// The status from what is paid, a cancelled or refunded invoice is owed nothing. At most 0,50 kr left or too much
// (öresavrundning) is paid, when something is paid.
function invoiceStatusFromPaid($iStatus, $iTotal, $iPaidAmount)
{
  $closed = $iStatus == 'CANCELLED' || $iStatus == 'REFUNDED';
  $owed = $closed ? 0 : invoiceMoney($iTotal);
  $paid = invoiceMoney($iPaidAmount);
  $rounding = !$closed && $paid > 0 ? invoiceRounding() : 0;
  if ($paid > $owed + $rounding + 0.005)
  {
    return 'OVERPAID';
  }
  if (!$closed && $paid >= $owed - $rounding - 0.005)
  {
    return 'PAID';
  }
  return $closed ? $iStatus : 'UNPAID';
}

// $iEventDate YYYY-MM-DD (the date of the payment, refund or cancellation), null = today. $iOldAmount and
// $iNewAmount only when the amount is changed (the columns are missing until the last part of patch 2.8 is run).
function addInvoiceHistory($iInvoiceId, $iOldStatus, $iNewStatus, $iOldPaidAmount, $iNewPaidAmount, $iComment, $iSwishPaymentId, $iChangedByUserId, $iEventDate = null,
                           $iOldAmount = null, $iNewAmount = null)
{
  $amounts = is_null($iNewAmount) ? array('', '') :
             array(', OLD_AMOUNT, NEW_AMOUNT', ', ' . number_format(invoiceMoney($iOldAmount), 2, '.', '') . ', ' . number_format(invoiceMoney($iNewAmount), 2, '.', ''));
  sqlQueryOrError(sprintf("INSERT INTO INVOICE_HISTORY (INVOICE_ID, OLD_STATUS, NEW_STATUS, OLD_PAID_AMOUNT, NEW_PAID_AMOUNT, EVENT_DATE, " .
                          "COMMENT, SWISH_PAYMENT_ID, CHANGED_BY_USER_ID, CRE_DATE" . $amounts[0] . ") VALUES (%d, %s, '%s', %s, %s, %s, %s, %s, %s, NOW()" . $amounts[1] . ")",
                          $iInvoiceId,
                          is_null($iOldStatus) ? 'NULL' : "'" . \db\mysql_real_escape_string($iOldStatus) . "'",
                          \db\mysql_real_escape_string($iNewStatus),
                          is_null($iOldPaidAmount) ? 'NULL' : number_format(invoiceMoney($iOldPaidAmount), 2, '.', ''),
                          number_format(invoiceMoney($iNewPaidAmount), 2, '.', ''),
                          is_null($iEventDate) ? 'CURDATE()' : "'" . \db\mysql_real_escape_string($iEventDate) . "'",
                          is_null($iComment) || $iComment == '' ? 'NULL' : "'" . \db\mysql_real_escape_string($iComment) . "'",
                          is_null($iSwishPaymentId) ? 'NULL' : "'" . \db\mysql_real_escape_string($iSwishPaymentId) . "'",
                          is_null($iChangedByUserId) ? 'NULL' : intval($iChangedByUserId)));
}

// A payment from Swish, added to what is already paid (two payments of the same invoice gives overpaid)
function applySwishPaymentToInvoice($iInvoiceId, $iAmount, $iPaymentId, $iDatePaid)
{
  $invoice = sqlFirstRow(sprintf("SELECT STATUS, AMOUNT, INVOICE_FEE, PAID_AMOUNT FROM INVOICES WHERE INVOICE_ID = %d FOR UPDATE", $iInvoiceId));
  if (is_null($invoice))
  {
    return;
  }
  $total = invoiceMoney($invoice['AMOUNT']) + invoiceMoney($invoice['INVOICE_FEE']);
  $paid = invoiceMoney($invoice['PAID_AMOUNT']) + invoiceMoney($iAmount);
  $status = invoiceStatusFromPaid($invoice['STATUS'], $total, $paid);
  sqlQueryOrError(sprintf("UPDATE INVOICES SET STATUS = '%s', PAID_AMOUNT = %s, PAID_DATE = %s WHERE INVOICE_ID = %d",
                          $status,
                          number_format($paid, 2, '.', ''),
                          is_null($iDatePaid) ? 'NOW()' : "'" . \db\mysql_real_escape_string($iDatePaid) . "'",
                          $iInvoiceId));
  addInvoiceHistory($iInvoiceId, $invoice['STATUS'], $status, $invoice['PAID_AMOUNT'], $paid, 'Swish', $iPaymentId, null,
                    is_null($iDatePaid) ? null : substr($iDatePaid, 0, 10));
}

// Only the characters Swish allows in the message, at most 50
function swishMessage($iText)
{
  $text = preg_replace('/[^a-zA-Z0-9åäöÅÄÖ :;.,?!()"\-]/u', ' ', $iText);
  $text = trim(preg_replace('/\s+/u', ' ', $text));
  if (preg_match('/^.{0,50}/u', $text, $matches))
  {
    $text = trim($matches[0]);
  }
  return $text;
}

// A new instructionUUID, 32 upper case hex characters
function swishNewPaymentId()
{
  return strtoupper(bin2hex(random_bytes(16)));
}

function isSwishPaymentId($iPaymentId)
{
  return is_string($iPaymentId) && preg_match('/^[0-9A-F]{32}$/', $iPaymentId) === 1;
}

// A request to Swish with the client certificate, returns status, headers and body
function swishRequest($iMethod, $iUrl, $iBody = null, $iContentType = 'application/json', $iUseCertificate = true)
{
  $headers = array();
  $curl = curl_init($iUrl);
  curl_setopt($curl, CURLOPT_CUSTOMREQUEST, $iMethod);
  curl_setopt($curl, CURLOPT_RETURNTRANSFER, true);
  curl_setopt($curl, CURLOPT_CONNECTTIMEOUT, 10);
  curl_setopt($curl, CURLOPT_TIMEOUT, 20);
  curl_setopt($curl, CURLOPT_SSL_VERIFYPEER, true);
  curl_setopt($curl, CURLOPT_SSL_VERIFYHOST, 2);
  if ($iUseCertificate)
  {
    curl_setopt($curl, CURLOPT_SSLCERT, invoiceSetting('GetSwishCertificateFile'));
    $keyFile = invoiceSetting('GetSwishKeyFile');
    if ($keyFile != '')
    {
      curl_setopt($curl, CURLOPT_SSLKEY, $keyFile);
    }
    $keyPassword = function_exists('GetSwishKeyPassword') ? GetSwishKeyPassword() : '';
    if ($keyPassword != '')
    {
      curl_setopt($curl, CURLOPT_SSLKEYPASSWD, $keyPassword);
    }
    $caFile = invoiceSetting('GetSwishCaFile');
    if ($caFile != '')
    {
      curl_setopt($curl, CURLOPT_CAINFO, $caFile);
    }
  }
  if (!is_null($iBody))
  {
    curl_setopt($curl, CURLOPT_POSTFIELDS, $iBody);
    curl_setopt($curl, CURLOPT_HTTPHEADER, array('Content-Type: ' . $iContentType));
  }
  curl_setopt($curl, CURLOPT_HEADERFUNCTION, function ($iCurl, $iHeader) use (&$headers) {
    $parts = explode(':', $iHeader, 2);
    if (count($parts) == 2)
    {
      $headers[strtolower(trim($parts[0]))] = trim($parts[1]);
    }
    return strlen($iHeader);
  });
  $body = curl_exec($curl);
  $response = new stdClass();
  $response->status = intval(curl_getinfo($curl, CURLINFO_HTTP_CODE));
  $response->headers = $headers;
  $response->body = $body === false ? null : $body;
  $response->error = $body === false ? curl_error($curl) : null;
  // Does nothing since PHP 8.0, deprecated in PHP 8.5
  if (PHP_MAJOR_VERSION < 8)
  {
    curl_close($curl);
  }
  return $response;
}

// The error from Swish as a text, e.g. "RP03 Callback URL is missing or does not use HTTPS"
function swishErrorText($iResponse)
{
  if (!is_null($iResponse->error))
  {
    return 'Swish: ' . $iResponse->error;
  }
  $errors = json_decode(is_null($iResponse->body) ? '' : $iResponse->body);
  $texts = array();
  if (is_array($errors))
  {
    foreach ($errors as $error)
    {
      if (is_object($error))
      {
        array_push($texts, trim((isset($error->errorCode) ? $error->errorCode : '') . ' ' . (isset($error->errorMessage) ? $error->errorMessage : '')));
      }
    }
  }
  return 'Swish (HTTP ' . $iResponse->status . ')' . (count($texts) > 0 ? ': ' . implode(', ', $texts) : '');
}

// A payment request without the payer's phone number (the Swish app is opened with the token, or the QR code is scanned).
// The reference is the invoice number, or $iReference (e.g. K123 for a map).
function swishCreatePaymentRequest($iPaymentId, $iInvoiceId, $iAmount, $iMessage, $iReference = null)
{
  $body = new stdClass();
  $body->payeePaymentReference = is_null($iReference) ? '' . intval($iInvoiceId) : preg_replace('/[^A-Za-z0-9]/', '', $iReference);
  $body->callbackUrl = invoiceSetting('GetSwishCallbackUrl');
  $body->payeeAlias = invoiceSetting('GetSwishPayeeAlias');
  $body->amount = number_format(invoiceMoney($iAmount), 2, '.', '');
  $body->currency = 'SEK';
  $body->message = swishMessage($iMessage);
  return swishRequest('PUT', invoiceSetting('GetSwishApiUrl') . '/v2/paymentrequests/' . $iPaymentId, json_encode($body));
}

function swishCancelPaymentRequest($iPaymentId)
{
  return swishRequest('PATCH', invoiceSetting('GetSwishApiUrl') . '/v1/paymentrequests/' . $iPaymentId,
                      '[{"op":"replace","path":"/status","value":"cancelled"}]', 'application/json-patch+json');
}

// The QR code of the token as a data url (svg), null when Swish doesn't answer
function swishQrCode($iToken)
{
  $body = new stdClass();
  $body->token = $iToken;
  $body->format = 'svg';
  $body->size = 300;
  $body->border = 0;
  $body->transparent = true;
  $response = swishRequest('POST', invoiceSetting('GetSwishQrUrl'), json_encode($body), 'application/json', false);
  if ($response->status != 200 || is_null($response->body) || strlen($response->body) == 0)
  {
    return null;
  }
  return 'data:image/svg+xml;base64,' . base64_encode($response->body);
}

// The Swish date (e.g. "2026-11-17T12:34:56.789+0100") as a local MySQL datetime
function swishDate($iDate)
{
  if (!is_string($iDate) || $iDate == '')
  {
    return null;
  }
  $time = strtotime($iDate);
  return $time === false ? null : date('Y-m-d H:i:s', $time);
}

// Asks Swish about the payment and saves the answer, the invoice is paid when Swish says PAID.
// Never trusts the callback itself, it can be posted by anyone. Returns the saved status.
// When Swish can't be asked: an error with $iFailOnError (the callback, Swish posts it again), otherwise
// still CREATED (the web page asks again).
function refreshSwishPayment($iPaymentId, $iFailOnError = false)
{
  if (!isSwishPaymentId($iPaymentId))
  {
    return null;
  }
  // * so it works also before the patch with MAP_ORDER_ID is run
  $payment = sqlFirstRow(sprintf("SELECT * FROM SWISH_PAYMENTS WHERE PAYMENT_ID = '%s' FOR UPDATE", $iPaymentId));
  if (is_null($payment))
  {
    return null;
  }
  if ($payment['STATUS'] != 'CREATED')
  {
    return $payment['STATUS'];
  }
  $response = swishRequest('GET', invoiceSetting('GetSwishApiUrl') . '/v1/paymentrequests/' . $iPaymentId);
  $swish = $response->status == 200 ? json_decode($response->body) : null;
  if (!is_object($swish) || !isset($swish->status) || !is_string($swish->status))
  {
    if ($iFailOnError)
    {
      trigger_error($response->status != 200 ? swishErrorText($response) : 'Swish: Felaktigt svar', E_USER_ERROR);
    }
    return 'CREATED';
  }
  $status = strtoupper($swish->status);
  if (!in_array($status, array('CREATED', 'PAID', 'DECLINED', 'ERROR', 'CANCELLED'), true))
  {
    $status = 'ERROR';
  }
  if ($status == 'CREATED')
  {
    return $status;
  }
  $amount = isset($swish->amount) ? invoiceMoney($swish->amount) : 0;
  $datePaid = isset($swish->datePaid) ? swishDate($swish->datePaid) : null;
  sqlQueryOrError(sprintf("UPDATE SWISH_PAYMENTS SET STATUS = '%s', AMOUNT = CASE WHEN '%s' = 'PAID' THEN %s ELSE AMOUNT END, " .
                          "PAYMENT_REFERENCE = %s, PAYER_ALIAS = %s, ERROR_CODE = %s, ERROR_MESSAGE = %s, DATE_PAID = %s, UPDATE_DATE = NOW() " .
                          "WHERE PAYMENT_ID = '%s' AND STATUS = 'CREATED'",
                          $status,
                          $status,
                          number_format($amount, 2, '.', ''),
                          invoiceSqlString(isset($swish->paymentReference) ? substr('' . $swish->paymentReference, 0, 64) : ''),
                          invoiceSqlString(isset($swish->payerAlias) ? substr('' . $swish->payerAlias, 0, 32) : ''),
                          invoiceSqlString(isset($swish->errorCode) ? substr('' . $swish->errorCode, 0, 16) : ''),
                          invoiceSqlString(isset($swish->errorMessage) ? substr('' . $swish->errorMessage, 0, 255) : ''),
                          is_null($datePaid) ? 'NULL' : "'" . $datePaid . "'",
                          $iPaymentId));
  if ($status == 'PAID' && !is_null($payment['INVOICE_ID']))
  {
    applySwishPaymentToInvoice(intval($payment['INVOICE_ID']), $amount, $iPaymentId, $datePaid);
  }
  elseif ($status == 'PAID' && isset($payment['MAP_ORDER_ID']) && !is_null($payment['MAP_ORDER_ID']))
  {
    applySwishPaymentToMapOrder(intval($payment['MAP_ORDER_ID']), $amount, $iPaymentId, $datePaid);
  }
  return $status;
}

// A bought map (mapExport) is paid, it can be downloaded when the whole amount is paid
function applySwishPaymentToMapOrder($iOrderId, $iAmount, $iPaymentId, $iDatePaid)
{
  $order = sqlFirstRow(sprintf("SELECT STATUS, AMOUNT, PAID_AMOUNT FROM MAP_ORDERS WHERE ORDER_ID = %d FOR UPDATE", $iOrderId));
  if (is_null($order))
  {
    return;
  }
  $paid = invoiceMoney($order['PAID_AMOUNT']) + invoiceMoney($iAmount);
  $status = $order['STATUS'] == 'UNPAID' && $paid >= invoiceMoney($order['AMOUNT']) ? 'PAID' : $order['STATUS'];
  sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET STATUS = '%s', PAID_AMOUNT = %s, PAID_DATE = %s, SWISH_PAYMENT_ID = '%s' WHERE ORDER_ID = %d",
                          $status,
                          number_format($paid, 2, '.', ''),
                          is_null($iDatePaid) ? 'NOW()' : "'" . \db\mysql_real_escape_string($iDatePaid) . "'",
                          \db\mysql_real_escape_string($iPaymentId),
                          $iOrderId));
  // Printed by the club: the responsible gets the order when it is paid, and it is paid (by itself)
  if ($status == 'PAID' && $order['STATUS'] == 'UNPAID')
  {
    sendMapOrderPrintMail($iOrderId, 'Betald med Swish' . (is_null($iDatePaid) ? '' : ' ' . substr($iDatePaid, 0, 10)) . '.');
    setMapOrderPrintStatus($iOrderId, 'PAID', null, 'ORDERED');
  }
}

// The statuses of a printed map, in order
function mapOrderPrintStatuses()
{
  return array('ORDERED', 'PAID', 'PRINTED', 'DELIVERED');
}

// Has the database the status of the printed maps (MAP_ORDERS.PRINT_STATUS and MAP_ORDER_HISTORY, the last part of
// sportclub_patch_2.8.sql)
function mapOrderHasPrintStatus()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW COLUMNS FROM MAP_ORDERS LIKE 'PRINT_STATUS'");
    $table = \db\mysql_query("SHOW TABLES LIKE 'MAP_ORDER_HISTORY'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0 && $table !== false && \db\mysql_num_rows($table) > 0;
  }
  return $has;
}

// The status of a printed map (a row of MAP_ORDERS): an order from before the status was ORDERED when it isn't paid,
// else PAID
function mapOrderPrintStatus($iRow)
{
  if (isset($iRow['PRINT_STATUS']) && !is_null($iRow['PRINT_STATUS']) && $iRow['PRINT_STATUS'] != '')
  {
    return $iRow['PRINT_STATUS'];
  }
  return $iRow['STATUS'] == 'UNPAID' ? 'ORDERED' : 'PAID';
}

// The status of a printed map is changed, saved in MAP_ORDER_HISTORY with by whom (null = by itself, e.g. paid with
// Swish). Only from $iOnlyFrom when it is given (paid doesn't undo printed). $iFirst: the order is made, its first
// status (by the buyer). Nothing when the map isn't printed, the status is the same or the database has no status.
function setMapOrderPrintStatus($iOrderId, $iStatus, $iUserId, $iOnlyFrom = null, $iFirst = false)
{
  if (!mapOrderHasPrintStatus() || !in_array($iStatus, mapOrderPrintStatuses(), true))
  {
    return false;
  }
  $order = sqlFirstRow(sprintf("SELECT STATUS, DELIVERY, PRINT_STATUS FROM MAP_ORDERS WHERE ORDER_ID = %d", $iOrderId));
  if (is_null($order) || $order['DELIVERY'] != 'PRINT')
  {
    return false;
  }
  $old = $iFirst ? null : mapOrderPrintStatus($order);
  if ((!is_null($iOnlyFrom) && $old !== $iOnlyFrom) || $old === $iStatus)
  {
    return false;
  }
  sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET PRINT_STATUS = '%s' WHERE ORDER_ID = %d", $iStatus, $iOrderId));
  sqlQueryOrError(sprintf("INSERT INTO MAP_ORDER_HISTORY (ORDER_ID, OLD_STATUS, NEW_STATUS, CHANGED_BY_USER_ID, CRE_DATE) " .
                          "VALUES (%d, %s, '%s', %s, NOW())", $iOrderId, is_null($old) ? 'NULL' : "'" . $old . "'", $iStatus,
                          is_null($iUserId) || intval($iUserId) <= 0 ? 'NULL' : intval($iUserId)));
  return true;
}

// The printed maps of an order are mailed once to the responsible (the text is made with the order, see
// mapExportPrintMailText), with how it is paid. Nothing when the order isn't printed or the mail is already sent.
function sendMapOrderPrintMail($iOrderId, $iPaymentText)
{
  $order = sqlFirstRow(sprintf("SELECT * FROM MAP_ORDERS WHERE ORDER_ID = %d", $iOrderId));
  $from = invoiceSetting('GetInvoiceEmailFrom');
  if (is_null($order) || !isset($order['DELIVERY']) || $order['DELIVERY'] != 'PRINT' || !is_null($order['PRINT_MAIL_SENT_DATE']) ||
      $from == '' || is_null($order['PRINT_EMAIL']) || $order['PRINT_EMAIL'] == '')
  {
    return false;
  }
  $eol = "\r\n";
  $headers = 'From: ' . $from . $eol . 'MIME-Version: 1.0' . $eol . 'Content-Type: text/plain; charset=UTF-8' . $eol .
             'Content-Transfer-Encoding: 8bit' . $eol;
  $subject = 'Utskrivna kartor K' . intval($iOrderId) . ' till ' . $order['PRINT_DATE'];
  if (!@mail($order['PRINT_EMAIL'], encodeMailHeader($subject), $order['PRINT_MAIL_TEXT'] . $eol . $iPaymentText . $eol, $headers))
  {
    return false;
  }
  sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET PRINT_MAIL_SENT_DATE = NOW() WHERE ORDER_ID = %d", $iOrderId));
  return true;
}

// The users that see the invoice and have an email
function invoiceEmails($iInvoiceId)
{
  $emails = invoiceEmailsOf(array(intval($iInvoiceId)));
  return isset($emails[intval($iInvoiceId)]) ? $emails[intval($iInvoiceId)] : array();
}

// The email addresses a reminder is sent to for each of the invoices (invoice id => addresses), one query for all
function invoiceEmailsOf($iInvoiceIds)
{
  $emails = array();
  if (count($iInvoiceIds) == 0)
  {
    return $emails;
  }
  // The same users as in myInvoicesWhere: the recipient, and everyone in the family of the recipient
  $result = sqlQueryOrError(
    "SELECT DISTINCT i.INVOICE_ID, u.email FROM INVOICES i " .
    "INNER JOIN users u ON (u.user_id = i.USER_ID OR (u.competitor_id IS NOT NULL AND u.competitor_id = i.COMPETITOR_ID) OR " .
    "  u.competitor_id IN (SELECT c.COMPETITOR_ID FROM RACE_COMPETITORS c WHERE c.FAMILY_ID IS NOT NULL AND (" .
    "    c.FAMILY_ID = i.FAMILY_ID OR " .
    "    c.FAMILY_ID = (SELECT ic.FAMILY_ID FROM RACE_COMPETITORS ic WHERE ic.COMPETITOR_ID = i.COMPETITOR_ID) OR " .
    "    c.FAMILY_ID = (SELECT uc.FAMILY_ID FROM users iu INNER JOIN RACE_COMPETITORS uc ON (iu.competitor_id = uc.COMPETITOR_ID) " .
    "                   WHERE iu.user_id = i.USER_ID)))) " .
    "WHERE i.INVOICE_ID IN (" . implode(',', array_map('intval', $iInvoiceIds)) . ") AND u.email IS NOT NULL AND u.email <> ''");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $email = trim($row['email']);
    if (filter_var($email, FILTER_VALIDATE_EMAIL))
    {
      $emails[intval($row['INVOICE_ID'])][strtolower($email)] = $email;
    }
  }
  \db\mysql_free_result($result);
  return array_map('array_values', $emails);
}

function encodeMailHeader($iText)
{
  return '=?UTF-8?B?' . base64_encode($iText) . '?=';
}

// ##########################################################
// # The emails of the invoices: the invoice and the        #
// # reminder, from templates saved by the economy          #
// # responsible (CLUB_SETTINGS INVOICE_MAIL_TEMPLATES) or  #
// # the defaults below (the template of the treasurer of   #
// # OK Orion). {fält} is replaced, a line with an empty    #
// # field is removed (e.g. "IBAN: {iban}" without IBAN).   #
// ##########################################################

function invoiceMailTypes()
{
  return array('INVOICE', 'REMINDER');
}

function invoiceMailSettingKey()
{
  return 'INVOICE_MAIL_TEMPLATES';
}

// The fields, Swedish => English (both work in a template)
function invoiceMailFieldNames()
{
  return array('namn' => 'name', 'rubrik' => 'title', 'meddelande' => 'message', 'fakturanr' => 'invoiceno',
               'fakturadatum' => 'invoicedate', 'förfallodatum' => 'duedate', 'period' => 'period', 'belopp' => 'amount',
               'totalt' => 'total', 'betalt' => 'paid', 'mottagare' => 'payee', 'kontotyp' => 'accounttype',
               'konto' => 'account', 'swish' => 'swish', 'iban' => 'iban', 'bic' => 'bic', 'bank' => 'bank',
               'länk' => 'link', 'specifikation' => 'specification', 'avsändare' => 'sender', 'epost' => 'email');
}

// The default templates (subject and body) of the invoice and the reminder
function invoiceMailDefaults()
{
  $payment = "Belopp att betala: {belopp}\n" .
             "Betalt hittills: {betalt} av {totalt}\n" .
             "\n" .
             "Mottagare: {mottagare}\n" .
             "{kontotyp}: {konto}\n" .
             "Swish: {swish}\n" .
             "IBAN: {iban}\n" .
             "BIC/SWIFT: {bic}\n" .
             "Förfallodatum: Betala snarast, dock senast {förfallodatum}\n" .
             "Meddelande på inbetalningen: {meddelande}\n" .
             "\n" .
             "Under Mina fakturor finns specifikationen, där kan du också betala med Swish: {länk}\n" .
             "\n" .
             "Tänk på att Tävlingsavgifter kan användas för ansökan om Friskvårdsbidrag hos din arbetsgivare.\n" .
             "\n" .
             "{avsändare}\n" .
             "Kassör {mottagare}\n" .
             "{epost}\n";
  $invoice = "Här kommer faktura på {rubrik}.\n" .
             "Perioden är {period}.\n" .
             "\n";
  $defaults = array();
  $defaults['INVOICE'] = array('subject' => '{mottagare} - {rubrik}', 'body' => "Hej!\n\n" . $invoice . $payment);
  $defaults['REMINDER'] = array('subject' => 'PÅMINNELSE - {mottagare} - {rubrik}',
                                'body' => "Hej!\n\n" .
                                          "Denna faktura är vad vi kan se fortfarande obetald (helt eller delvis).\n" .
                                          "Har du redan betalt kan du bortse från påminnelsen.\n\n" .
                                          "===================================================\n\n" .
                                          $invoice . $payment);
  return $defaults;
}

function invoiceMailSettingsExist()
{
  return !is_null(sqlFirstRow("SHOW TABLES LIKE 'CLUB_SETTINGS'"));
}

// The templates of the invoice and the reminder: the saved one, or the default (isDefault)
function invoiceMailTemplates()
{
  $defaults = invoiceMailDefaults();
  $saved = null;
  if (invoiceMailSettingsExist())
  {
    $row = sqlFirstRow(sprintf("SELECT SETTING_VALUE FROM CLUB_SETTINGS WHERE SETTING_KEY = '%s'", invoiceMailSettingKey()));
    $saved = is_null($row) ? null : json_decode($row['SETTING_VALUE'], true);
  }
  $templates = array();
  foreach (invoiceMailTypes() as $type)
  {
    $template = is_array($saved) && isset($saved[$type]['subject']) && isset($saved[$type]['body']) &&
                is_string($saved[$type]['subject']) && is_string($saved[$type]['body']) ? $saved[$type] : null;
    $templates[$type] = array('subject' => is_null($template) ? $defaults[$type]['subject'] : $template['subject'],
                              'body' => is_null($template) ? $defaults[$type]['body'] : $template['body'],
                              'isDefault' => is_null($template));
  }
  return $templates;
}

// The templates to save, a null template is the default again (nothing saved when all are the default)
function saveInvoiceMailTemplates($iTemplates, $iUserId)
{
  if (!invoiceMailSettingsExist())
  {
    trigger_error('Databasen saknar tabellen CLUB_SETTINGS, kör sportclub_patch_2.7.sql.', E_USER_ERROR);
  }
  if (count($iTemplates) == 0)
  {
    sqlQueryOrError(sprintf("DELETE FROM CLUB_SETTINGS WHERE SETTING_KEY = '%s'", invoiceMailSettingKey()));
    return;
  }
  sqlQueryOrError(sprintf("INSERT INTO CLUB_SETTINGS (SETTING_KEY, SETTING_VALUE, MOD_BY_USER_ID, MOD_DATE) VALUES ('%s', '%s', %d, NOW()) " .
                          "ON DUPLICATE KEY UPDATE SETTING_VALUE = VALUES(SETTING_VALUE), MOD_BY_USER_ID = VALUES(MOD_BY_USER_ID), MOD_DATE = VALUES(MOD_DATE)",
                          invoiceMailSettingKey(),
                          \db\mysql_real_escape_string(json_encode($iTemplates)),
                          intval($iUserId)));
}

function invoiceMailMoney($iValue)
{
  return number_format(invoiceMoney($iValue), 2, ',', ' ') . ' kr';
}

// The values of the fields for the invoice (a row of INVOICES with the batch: TITLE, INVOICE_DATE, DUE_DATE,
// PERIOD_FROM, PERIOD_TO). $iPayment: payee, accountType, account, iban, bic, bankName and swishNumber (the account
// of the club, from the web page), $iSender the name of who sends. An empty value removes its line.
function invoiceMailFields($iInvoice, $iPayment, $iSender)
{
  $total = invoiceMoney(invoiceMoney($iInvoice['AMOUNT']) + invoiceMoney($iInvoice['INVOICE_FEE']));
  $paid = invoiceMoney($iInvoice['PAID_AMOUNT']);
  $payment = function ($iName) use ($iPayment)
  {
    return is_object($iPayment) && isset($iPayment->$iName) && is_string($iPayment->$iName) ? trim($iPayment->$iName) : '';
  };
  $specification = array();
  $result = sqlQueryOrError(sprintf("SELECT DESCRIPTION, AMOUNT FROM INVOICE_ROWS WHERE INVOICE_ID = %d ORDER BY SORT_ORDER, ROW_ID", $iInvoice['INVOICE_ID']));
  while ($row = \db\mysql_fetch_assoc($result))
  {
    array_push($specification, '  ' . $row['DESCRIPTION'] . ': ' . invoiceMailMoney($row['AMOUNT']));
  }
  \db\mysql_free_result($result);
  $account = $payment('account');
  return array(
    'namn' => $iInvoice['RECIPIENT_NAME'],
    'rubrik' => $iInvoice['TITLE'],
    'meddelande' => $iInvoice['MESSAGE'],
    'fakturanr' => strval($iInvoice['INVOICE_ID']),
    'fakturadatum' => substr($iInvoice['INVOICE_DATE'], 0, 10),
    'förfallodatum' => substr($iInvoice['DUE_DATE'], 0, 10),
    'period' => isset($iInvoice['PERIOD_FROM']) && !is_null($iInvoice['PERIOD_FROM']) && !is_null($iInvoice['PERIOD_TO']) ?
                substr($iInvoice['PERIOD_FROM'], 0, 10) . ' - ' . substr($iInvoice['PERIOD_TO'], 0, 10) : '',
    'belopp' => invoiceMailMoney(max(0, $total - $paid)),
    'totalt' => invoiceMailMoney($total),
    'betalt' => $paid > 0 ? invoiceMailMoney($paid) : '',
    'mottagare' => $payment('payee'),
    'kontotyp' => $account == '' ? '' : ($payment('accountType') != '' ? $payment('accountType') : 'Bankgiro'),
    'konto' => $account,
    'swish' => $payment('swishNumber'),
    'iban' => $payment('iban'),
    'bic' => $payment('bic'),
    'bank' => $payment('bankName'),
    'länk' => invoiceSetting('GetInvoiceWebUrl'),
    'specifikation' => count($specification) > 0 ? "\n" . implode("\n", $specification) : '',
    'avsändare' => trim($iSender),
    'epost' => invoiceMailAddress(invoiceSetting('GetInvoiceEmailFrom')));
}

// The address of "Club <ekonomi@hostname.com>"
function invoiceMailAddress($iFrom)
{
  return preg_match('/<([^<>]+)>/', $iFrom, $match) ? trim($match[1]) : trim($iFrom);
}

// The text with the fields replaced ({namn} or {name}, any case). A line with a field that is empty is removed, an
// unknown field is kept as it is.
function renderInvoiceMail($iTemplate, $iFields)
{
  $names = invoiceMailFieldNames();
  $byName = array();
  foreach ($names as $sv => $en)
  {
    $byName[$sv] = $sv;
    $byName[$en] = $sv;
  }
  $lower = function ($iValue)
  {
    return function_exists('mb_strtolower') ? mb_strtolower($iValue, 'UTF-8') : strtolower($iValue);
  };
  $lines = array();
  foreach (preg_split('/\r\n|\r|\n/', $iTemplate) as $line)
  {
    $empty = false;
    $text = preg_replace_callback('/\{([^{}\s]+)\}/u', function ($iMatch) use ($byName, $iFields, $lower, &$empty)
    {
      $name = $lower($iMatch[1]);
      if (!isset($byName[$name]))
      {
        return $iMatch[0];
      }
      $value = isset($iFields[$byName[$name]]) ? strval($iFields[$byName[$name]]) : '';
      if ($value == '')
      {
        $empty = true;
      }
      return $value;
    }, $line);
    if (!$empty)
    {
      array_push($lines, rtrim($text));
    }
  }
  // At most one empty line in a row
  return trim(preg_replace("/\n{3,}/", "\n\n", implode("\n", $lines)));
}

// The subject and the text of the mail of the invoice ($iType INVOICE or REMINDER), $iTemplate overrides the saved
function invoiceMailText($iInvoice, $iType, $iPayment, $iSender, $iTemplate = null)
{
  $templates = invoiceMailTemplates();
  $template = is_null($iTemplate) ? $templates[$iType] : $iTemplate;
  $fields = invoiceMailFields($iInvoice, $iPayment, $iSender);
  $mail = new stdClass();
  $mail->subject = str_replace(array("\r", "\n"), ' ', renderInvoiceMail($template['subject'], $fields));
  $mail->body = renderInvoiceMail($template['body'], $fields);
  return $mail;
}

// Sends the invoice ($iType INVOICE) or a reminder (REMINDER) to the users of the invoice, returns the addresses it
// was sent to
function sendInvoiceMail($iInvoice, $iType, $iPayment, $iSender)
{
  $from = invoiceSetting('GetInvoiceEmailFrom');
  if ($from == '')
  {
    trigger_error('Avsändaren av e-post saknas, GetInvoiceEmailFrom() i swishKeys.php.', E_USER_ERROR);
  }
  $emails = invoiceEmails($iInvoice['INVOICE_ID']);
  if (count($emails) == 0)
  {
    return $emails;
  }
  $mail = invoiceMailText($iInvoice, $iType, $iPayment, $iSender);
  $headers = "From: " . $from . "\r\n" .
             "MIME-Version: 1.0\r\n" .
             "Content-Type: text/plain; charset=UTF-8\r\n" .
             "Content-Transfer-Encoding: 8bit\r\n";
  $sent = array();
  foreach ($emails as $email)
  {
    if (mail($email, encodeMailHeader($mail->subject), str_replace("\n", "\r\n", $mail->body) . "\r\n", $headers))
    {
      array_push($sent, $email);
    }
  }
  return $sent;
}

?>
