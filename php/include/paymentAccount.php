<?php
//############################################################
//########## MAKE SURE SET PERMISSIONS TO 0600 ###############
//############################################################
//# File:    paymentAccount.php                              #
//# Created: 2026-12-09                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# The account the invoices are paid to, printed on the     #
//# invoices (see README "Invoices and Swish"). Only sent to #
//# somebody logged in (settings/jsonSettingsQuery.php,      #
//# iKey PAYMENT_ACCOUNT). Never put them in the club config #
//# file (src/models/clubs), it is sent to every browser.    #
//# An empty value isn't printed on the invoices.            #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-12-09  PatSjo  Initial version                      #
//############################################################

// "Bankgiro" or "PlusGirot"
function GetPaymentAccountType()
{
    return "";
}

// The bankgiro or plusgiro number, e.g. "123-4567"
function GetPaymentAccount()
{
    return "";
}

// For payments from abroad: the IBAN of the account, e.g. "SE35 0000 0000 0001 0002 0003"
function GetPaymentIban()
{
    return "";
}

// For payments from abroad: the BIC/SWIFT code of the bank, e.g. "SWEDSESS"
function GetPaymentBic()
{
    return "";
}

// The name of the bank, shown with the IBAN and BIC/SWIFT, e.g. "Swedbank"
function GetPaymentBankName()
{
    return "";
}

// The Swish number printed on the invoices, e.g. "123-456 78 90"
function GetPaymentSwishNumber()
{
    return "";
}
?>
