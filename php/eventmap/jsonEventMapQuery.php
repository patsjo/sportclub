<?php
//############################################################
//# File:    jsonEventMapQuery.php                           #
//# Created: 2026-06-01                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Returns all events (eventor + legacy) for the map, read  #
//# only from the database. No call to Eventor here.         #
//# Parameters: iType                                        #
//#   EVENTS (default)  all events, without their pages      #
//#   EVENT             eventId, source, one event with its  #
//#                     page (text, links and files)         #
//#   SECTION           menuPath, the events with pages in   #
//#                     the section and the ones below it    #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/functions.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/users.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/eventmap.php");

cors();

$json = file_get_contents('php://input');
$input = json_decode($json);

OpenDatabase();

$type = is_object($input) && isset($input->iType) ? $input->iType : 'EVENTS';

if ($type === 'EVENTS')
{
  $rows = getEventMapEvents('', false);
}
elseif ($type === 'EVENT')
{
  if (!isset($input->eventId) || !isset($input->source))
  {
    eventMapError('Felaktig parameter "eventId" eller "source"');
  }
  // An object, so that a missing event still is a JSON answer
  $rows = new stdClass();
  $rows->event = getEventMapEvent($input->eventId, $input->source);
}
elseif ($type === 'SECTION')
{
  $path = eventMapMenuPath($input);
  $rows = is_null($path) ? array() : getEventMapGroup($path);
}
else
{
  eventMapError('Felaktig parameter "iType"');
}

CloseDatabase();

header("Content-Type: application/json");
ini_set('precision', 20);
ini_set('serialize_precision', 14);
echo json_encode($rows);

?>
