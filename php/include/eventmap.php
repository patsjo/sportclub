<?php
//############################################################
//# File:    eventmap.php                                    #
//# Created: 2026-12-29                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Shared helpers for the events on the event map and their #
//# pages (sections, place, text, links and images). The     #
//# images are stored in the news folder, see news.php.      #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/users.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/news.php");

$cEVENTMAP_FILE_TYPES = array('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf');
$cEVENTMAP_MAX_FILE_SIZE = 10000000;

function eventMapError($iMessage)
{
  trigger_error($iMessage, E_USER_ERROR);
  exit(1);
}

function eventMapSource($iSource)
{
  return $iSource === 'eventor' ? 'eventor' : 'legacy';
}

function eventMapSqlString($iValue)
{
  return is_null($iValue) || $iValue === '' ? 'NULL' : "'" . \db\mysql_real_escape_string($iValue) . "'";
}

function eventMapWhere($iEventId, $iSource)
{
  return sprintf("EVENT_ID = '%s' AND SOURCE = '%s'",
                 \db\mysql_real_escape_string((string)$iEventId), eventMapSource($iSource));
}

// A text from the request, trimmed, null when it is empty
function eventMapText($iInput, $iName, $iMaxLength)
{
  if (!isset($iInput->$iName))
  {
    return null;
  }
  if (!is_string($iInput->$iName))
  {
    eventMapError('Felaktig parameter "' . $iName . '"');
  }
  $value = trim($iInput->$iName);
  $length = function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
  if ($length > $iMaxLength)
  {
    eventMapError('Felaktig parameter "' . $iName . '", max ' . $iMaxLength . ' tecken.');
  }
  return $value === '' ? null : $value;
}

// The same format as the paths of the web pages, e.g. /Arrangemang/Sommarserien/2026
function eventMapMenuPath($iInput)
{
  $path = eventMapText($iInput, 'menuPath', 255);
  if (!is_null($path) && !preg_match('~^(/[^/]+)+$~', $path))
  {
    eventMapError('Felaktig parameter "menuPath", ska vara som /Arrangemang/Sommarserien/2026');
  }
  return $path;
}

// The sections of an event. Required, so that a web page from before there could be several never removes them.
function eventMapMenuPaths($iInput)
{
  if (!isset($iInput->menuPaths) || !is_array($iInput->menuPaths))
  {
    eventMapError('Felaktig parameter "menuPaths", ladda om sidan och försök igen.');
  }
  $paths = array();
  foreach ($iInput->menuPaths as $menuPath)
  {
    $x = new stdClass();
    $x->menuPath = $menuPath;
    $path = eventMapMenuPath($x);
    if (!is_null($path))
    {
      array_push($paths, $path);
    }
  }
  return $paths;
}

// Spaces and upper and lower case are ignored, the same as for the paths of the web pages (utils/htmlEditorMenuHelper.ts)
function eventMapPathKey($iMenuPath)
{
  $path = preg_replace('/\s+/u', '', $iMenuPath);
  return function_exists('mb_strtolower') ? mb_strtolower($path, 'UTF-8') : strtolower($path);
}

function eventMapRow2Event($iRow)
{
  $x = new stdClass();
  $x->eventId = $iRow['EVENT_ID'];
  $x->source = $iRow['SOURCE'];
  $x->name = $iRow['NAME'];
  $x->date = $iRow['EVENT_DATE'];
  $x->classificationId = $iRow['CLASSIFICATION_ID'];
  $x->longitude = floatval($iRow['LONGITUDE']);
  $x->latitude = floatval($iRow['LATITUDE']);
  $x->startCount = is_null($iRow['START_COUNT']) ? null : intval($iRow['START_COUNT']);
  $x->url = $iRow['URL'];
  $x->orderBy = intval($iRow['ORDER_BY']);
  $x->eventStatus = $iRow['EVENT_STATUS'];
  $x->menuPaths = array();
  $x->place = $iRow['PLACE'];
  return $x;
}

// The events with their sections, with $iFull also the text, links and files of their pages
function getEventMapEvents($iWhere, $iFull)
{
  $result = sqlQueryOrError(
    "SELECT EVENT_ID, SOURCE, NAME, DATE_FORMAT(EVENT_DATE, '%Y-%m-%d') AS EVENT_DATE, CLASSIFICATION_ID, LONGITUDE, " .
    "LATITUDE, START_COUNT, URL, ORDER_BY, EVENT_STATUS, PLACE" . ($iFull ? ", DESCRIPTION, LINKS" : "") .
    " FROM EVENTMAP_EVENTS E" . (strlen($iWhere) > 0 ? " WHERE " . $iWhere : "") .
    " ORDER BY E.EVENT_DATE ASC, ORDER_BY ASC, NAME ASC");
  $events = array();
  $eventsByKey = array();
  $keys = array();
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $x = eventMapRow2Event($row);
    if ($iFull)
    {
      $links = is_null($row['LINKS']) ? null : json_decode($row['LINKS']);
      $x->description = is_null($row['DESCRIPTION']) ? '' : $row['DESCRIPTION'];
      $x->links = is_array($links) ? $links : array();
      $x->files = array();
    }
    $eventsByKey[$x->source . '#' . $x->eventId] = $x;
    array_push($keys, sprintf("('%s', '%s')", \db\mysql_real_escape_string($x->eventId), $x->source));
    array_push($events, $x);
  }
  \db\mysql_free_result($result);

  if (count($keys) > 0)
  {
    $result = sqlQueryOrError(
      "SELECT EVENT_ID, SOURCE, MENU_PATH FROM EVENTMAP_SECTIONS" .
      // All events are read without a list of them
      (strlen($iWhere) > 0 ? " WHERE (EVENT_ID, SOURCE) IN (" . implode(', ', $keys) . ")" : "") .
      " ORDER BY EVENT_ID, SOURCE, ORDER_FIELD");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $key = $row['SOURCE'] . '#' . $row['EVENT_ID'];
      if (isset($eventsByKey[$key]))
      {
        array_push($eventsByKey[$key]->menuPaths, $row['MENU_PATH']);
      }
    }
    \db\mysql_free_result($result);
  }

  if ($iFull && count($keys) > 0)
  {
    $result = sqlQueryOrError(
      "SELECT EF.EVENT_ID, EF.SOURCE, EF.CAPTION, F.file_id, F.file_name, F.mime_type, F.file_size, F.image_width, F.image_height " .
      "FROM EVENTMAP_FILES EF INNER JOIN files F ON (EF.FILE_ID = F.file_id) " .
      "WHERE (EF.EVENT_ID, EF.SOURCE) IN (" . implode(', ', $keys) . ") ORDER BY EF.ORDER_FIELD, F.file_id");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $key = $row['SOURCE'] . '#' . $row['EVENT_ID'];
      if (!isset($eventsByKey[$key]))
      {
        continue;
      }
      $file = new stdClass();
      $file->fileId = intval($row['file_id']);
      $file->fileName = $row['file_name'];
      $file->fileType = $row['mime_type'];
      $file->fileSize = intval($row['file_size']);
      $file->imageWidth = intval($row['image_width']);
      $file->imageHeight = intval($row['image_height']);
      $file->caption = is_null($row['CAPTION']) ? '' : $row['CAPTION'];
      array_push($eventsByKey[$key]->files, $file);
    }
    \db\mysql_free_result($result);
  }
  return $events;
}

function getEventMapEvent($iEventId, $iSource)
{
  $events = getEventMapEvents(eventMapWhere($iEventId, $iSource), true);
  return count($events) > 0 ? $events[0] : null;
}

// The events in a section and the sections below it, each event once. Spaces are ignored, the same as for the paths of the web pages
// (utils/htmlEditorMenuHelper.ts), and the collation ignores upper and lower case.
function getEventMapGroup($iMenuPath)
{
  $path = preg_replace('/\s+/u', '', $iMenuPath);
  $escaped = \db\mysql_real_escape_string($path);
  $escapedLike = \db\mysql_real_escape_string(addcslashes($path, '\\%_'));
  return getEventMapEvents("EXISTS (SELECT 1 FROM EVENTMAP_SECTIONS S WHERE S.EVENT_ID = E.EVENT_ID AND S.SOURCE = E.SOURCE AND " .
                           "(REPLACE(S.MENU_PATH, ' ', '') = '" . $escaped . "' OR " .
                           "REPLACE(S.MENU_PATH, ' ', '') LIKE '" . $escapedLike . "/%'))", true);
}

// Replaces the sections of an event, the same section is only saved once
function saveEventMapMenuPaths($iEventId, $iSource, $iMenuPaths)
{
  sqlQueryOrError("DELETE FROM EVENTMAP_SECTIONS WHERE " . eventMapWhere($iEventId, $iSource));
  $pathKeys = array();
  foreach ($iMenuPaths as $menuPath)
  {
    $pathKey = eventMapPathKey($menuPath);
    if (in_array($pathKey, $pathKeys, true))
    {
      continue;
    }
    sqlQueryOrError(sprintf("INSERT INTO EVENTMAP_SECTIONS (EVENT_ID, SOURCE, ORDER_FIELD, MENU_PATH) VALUES ('%s', '%s', %d, %s)",
                            \db\mysql_real_escape_string((string)$iEventId), eventMapSource($iSource), count($pathKeys),
                            eventMapSqlString($menuPath)));
    array_push($pathKeys, $pathKey);
  }
}

function getEventMapFileIds($iEventId, $iSource)
{
  $fileIds = array();
  $result = sqlQueryOrError("SELECT FILE_ID FROM EVENTMAP_FILES WHERE " . eventMapWhere($iEventId, $iSource));
  while ($row = \db\mysql_fetch_assoc($result))
  {
    array_push($fileIds, intval($row['FILE_ID']));
  }
  \db\mysql_free_result($result);
  return $fileIds;
}

// The files are only used by the event, the rows in EVENTMAP_FILES are deleted by the foreign key
function deleteEventMapFiles($iFileIds)
{
  foreach ($iFileIds as $fileId)
  {
    sqlQueryOrError(sprintf("DELETE FROM files WHERE folder_id = %d AND file_id = %d", cNEWS_FOLDER_ID, $fileId));
  }
}

// The sections are deleted by the foreign key
function deleteEventMapEvent($iEventId, $iSource)
{
  deleteEventMapFiles(getEventMapFileIds($iEventId, $iSource));
  sqlQueryOrError("DELETE FROM EVENTMAP_EVENTS WHERE " . eventMapWhere($iEventId, $iSource));
}

function eventMapLinks($iInput)
{
  $links = array();
  foreach (isset($iInput->links) && is_array($iInput->links) ? $iInput->links : array() as $link)
  {
    $x = new stdClass();
    $x->name = is_object($link) ? eventMapText($link, 'name', 100) : null;
    $x->url = is_object($link) ? eventMapText($link, 'url', 1000) : null;
    if (is_null($x->name) || is_null($x->url) || !preg_match('~^(https?://|/)~i', $x->url))
    {
      eventMapError('Felaktig parameter "links", namn och en länk som börjar med https:// måste anges.');
    }
    array_push($links, $x);
  }
  return $links;
}

// Saves the page of an event that already is on the map, and returns the event
function saveEventMapPage($iInput)
{
  global $user_id;
  global $cEVENTMAP_FILE_TYPES;
  global $cEVENTMAP_MAX_FILE_SIZE;

  if (!isset($iInput->eventId) || !is_string($iInput->eventId) || trim($iInput->eventId) === '')
  {
    eventMapError('Felaktig parameter "eventId"');
  }
  $eventId = $iInput->eventId;
  $source = eventMapSource(isset($iInput->source) ? $iInput->source : null);
  if (is_null(getEventMapEvent($eventId, $source)))
  {
    eventMapError('Arrangemanget finns inte längre.');
  }

  $menuPaths = eventMapMenuPaths($iInput);
  $place = eventMapText($iInput, 'place', 255);
  // HTML from the editor of the web pages, images in the text are included as base64
  $description = eventMapText($iInput, 'description', 10000000);
  $links = eventMapLinks($iInput);
  $oldFileIds = getEventMapFileIds($eventId, $source);

  // Check all files before the first is saved
  $files = isset($iInput->iFiles) && is_array($iInput->iFiles) ? $iInput->iFiles : array();
  foreach ($files as $file)
  {
    if (!is_object($file) || !isset($file->iFileID))
    {
      eventMapError('Felaktig parameter "iFiles"');
    }
    if ($file->iFileID != -1)
    {
      if (!in_array(intval($file->iFileID), $oldFileIds, true))
      {
        eventMapError('Filen hör inte till arrangemanget.');
      }
      continue;
    }
    if (!isset($file->iFileData) || !isset($file->iFileName) || !isset($file->iMimeType))
    {
      eventMapError('Filen saknas.');
    }
    if (!in_array($file->iMimeType, $cEVENTMAP_FILE_TYPES, true))
    {
      eventMapError('Filtypen stöds inte, använd PNG, JPG, GIF, WEBP eller PDF.');
    }
    $file->iFileName = basename(str_replace('\\', '/', $file->iFileName));
    $file->iFileSize = strlen(base64_decode($file->iFileData));
    if ($file->iFileSize <= 0 || $file->iFileSize > $cEVENTMAP_MAX_FILE_SIZE || strlen($file->iFileName) > 255)
    {
      eventMapError('Filen är tom, större än 10 MB eller har ett för långt namn.');
    }
  }

  sqlQueryOrError(sprintf("UPDATE EVENTMAP_EVENTS SET PLACE = %s, DESCRIPTION = %s, LINKS = %s WHERE %s",
                          eventMapSqlString($place), eventMapSqlString($description),
                          count($links) > 0 ? eventMapSqlString(json_encode($links, JSON_UNESCAPED_UNICODE)) : 'NULL',
                          eventMapWhere($eventId, $source)));
  saveEventMapMenuPaths($eventId, $source, $menuPaths);

  sqlQueryOrError("DELETE FROM EVENTMAP_FILES WHERE " . eventMapWhere($eventId, $source));
  $keptFileIds = array();
  foreach ($files as $order => $file)
  {
    $caption = eventMapText($file, 'caption', 255);
    if ($file->iFileID == -1)
    {
      list($fileId) = insertNewsFile($file, $user_id, date("Y-m-d G:i:s"));
    }
    else
    {
      $fileId = intval($file->iFileID);
      if (in_array($fileId, $keptFileIds, true))
      {
        continue;
      }
      array_push($keptFileIds, $fileId);
    }
    sqlQueryOrError(sprintf("INSERT INTO EVENTMAP_FILES (EVENT_ID, SOURCE, FILE_ID, ORDER_FIELD, CAPTION) VALUES ('%s', '%s', %d, %d, %s)",
                            \db\mysql_real_escape_string($eventId), $source, $fileId, $order, eventMapSqlString($caption)));
  }
  deleteEventMapFiles(array_diff($oldFileIds, $keptFileIds));

  return getEventMapEvent($eventId, $source);
}

// Adds several events to a section, or removes them from it. Their other sections are kept.
function saveEventMapSection($iInput, $iAdd)
{
  $menuPath = eventMapMenuPath($iInput);
  if (is_null($menuPath))
  {
    eventMapError('Felaktig parameter "menuPath"');
  }
  if (!isset($iInput->events) || !is_array($iInput->events))
  {
    eventMapError('Felaktig parameter "events"');
  }
  foreach ($iInput->events as $event)
  {
    if (!is_object($event) || !isset($event->eventId) || !isset($event->source))
    {
      eventMapError('Felaktig parameter "events"');
    }
    $saved = getEventMapEvent($event->eventId, $event->source);
    if (is_null($saved))
    {
      eventMapError('Arrangemanget finns inte längre.');
    }
    $menuPaths = array();
    foreach ($saved->menuPaths as $path)
    {
      if ($iAdd || eventMapPathKey($path) !== eventMapPathKey($menuPath))
      {
        array_push($menuPaths, $path);
      }
    }
    if ($iAdd)
    {
      array_push($menuPaths, $menuPath);
    }
    saveEventMapMenuPaths($event->eventId, $event->source, $menuPaths);
  }
}

?>
