# Outlook desktop (classic) bridge for the MCP server.
# Loaded by bridge.js, which sets $Action and $InputJson (UTF-8 JSON) before dot-sourcing this file.
# Writes a single JSON document to stdout: { "ok": true, "result": ... } or { "ok": false, "error": "..." }

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$MaxBodyChars = 50000
$MaxAttachmentChars = 100000
$TextExtensions = @('.txt', '.csv', '.tsv', '.md', '.json', '.xml', '.ics', '.log', '.htm', '.html')

function Get-Arg($name, $default = $null) {
  if ($null -ne $script:A -and $script:A.PSObject.Properties.Name -contains $name -and $null -ne $script:A.$name) {
    return $script:A.$name
  }
  return $default
}

function Get-Outlook {
  try {
    return [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application')
  } catch {
    return New-Object -ComObject Outlook.Application
  }
}

function Format-Date($d) {
  if ($null -eq $d) { return $null }
  return ([datetime]$d).ToString('yyyy-MM-ddTHH:mm')
}

function Parse-Date($s) {
  if ([string]::IsNullOrWhiteSpace($s)) { return $null }
  return [datetime]::Parse($s, [Globalization.CultureInfo]::InvariantCulture)
}

# Outlook's Restrict() expects dates in the user's locale short format.
function Filter-Date($d) {
  return ([datetime]$d).ToString('g')
}

function Escape-Dasl($s) {
  return ([string]$s).Replace("'", "''")
}

# ---------------------------------------------------------------- mailbox selection
# An Outlook profile can hold several mailboxes (e.g. a colleague's shared mailbox),
# and the profile's default store is not always the user's own. We pick the store and
# sending account for one address: the 'mailbox' argument, else OUTLOOK_MAILBOX, else
# the signed-in user's own address.

function Get-UserAddress($ns) {
  try {
    $ex = $ns.CurrentUser.AddressEntry.GetExchangeUser()
    if ($null -ne $ex -and $ex.PrimarySmtpAddress) { return [string]$ex.PrimarySmtpAddress }
  } catch {}
  return [string]$ns.CurrentUser.AddressEntry.Address
}

function Select-Mailbox($ns) {
  $want = Get-Arg 'mailbox' $null
  if (-not $want) { $want = $env:OUTLOOK_MAILBOX }
  if (-not $want) { $want = Get-UserAddress $ns }
  $mbx = [pscustomobject]@{ Address = $want; Store = $null; Account = $null }
  foreach ($acc in $ns.Accounts) {
    if ([string]$acc.SmtpAddress -ieq $want) {
      $mbx.Account = $acc
      try { $mbx.Store = $acc.DeliveryStore } catch {}
      break
    }
  }
  if ($null -eq $mbx.Store) {
    foreach ($st in $ns.Stores) {
      if ([string]$st.DisplayName -ieq $want) { $mbx.Store = $st; break }
    }
  }
  if ($null -eq $mbx.Store -and ((Get-Arg 'mailbox' $null) -or $env:OUTLOOK_MAILBOX)) {
    $names = @(); foreach ($st in $ns.Stores) { $names += [string]$st.DisplayName }
    throw "Mailbox '$want' not found in Outlook. Available: $($names -join ', ')"
  }
  return $mbx
}

function Get-Default([int]$kind) {
  if ($null -ne $script:Mbx.Store) { return $script:Mbx.Store.GetDefaultFolder($kind) }
  return $script:Ns.GetDefaultFolder($kind)
}

function Set-SendAccount($item) {
  if ($null -ne $script:Mbx.Account) {
    try { $item.SendUsingAccount = $script:Mbx.Account } catch {}
  }
}

function Get-MailFolder($ns, $name) {
  if ([string]::IsNullOrWhiteSpace($name)) { $name = 'inbox' }
  switch ($name.ToLower()) {
    'inbox'   { return (Get-Default 6) }
    'sent'    { return (Get-Default 5) }
    'sent items' { return (Get-Default 5) }
    'drafts'  { return (Get-Default 16) }
    'deleted' { return (Get-Default 3) }
    'deleted items' { return (Get-Default 3) }
    'junk'    { return (Get-Default 23) }
    'outbox'  { return (Get-Default 4) }
  }
  $inbox = (Get-Default 6)
  foreach ($f in $inbox.Folders) { if ($f.Name -ieq $name) { return $f } }
  $root = $inbox.Parent
  foreach ($f in $root.Folders) { if ($f.Name -ieq $name) { return $f } }
  foreach ($f in $root.Folders) {
    foreach ($sub in $f.Folders) { if ($sub.Name -ieq $name) { return $sub } }
  }
  throw "Folder '$name' not found."
}

function Get-SenderAddress($m) {
  try {
    if ($m.SenderEmailType -eq 'EX') {
      $ex = $m.Sender.GetExchangeUser()
      if ($null -ne $ex) { return $ex.PrimarySmtpAddress }
    }
  } catch {}
  return $m.SenderEmailAddress
}

function Get-Preview($body) {
  $p = (([string]$body) -replace '\s+', ' ').Trim()
  if ($p.Length -gt 200) { $p = $p.Substring(0, 200) }
  return $p
}

function Convert-Mail($m, [bool]$withBody = $false) {
  $o = [ordered]@{
    id          = $m.EntryID
    subject     = $m.Subject
    from        = $m.SenderName
    fromAddress = (Get-SenderAddress $m)
    to          = $m.To
    cc          = $m.CC
    received    = (Format-Date $m.ReceivedTime)
    unread      = [bool]$m.UnRead
    importance  = @('low', 'normal', 'high')[[int]$m.Importance]
    attachments = [int]$m.Attachments.Count
    categories  = $m.Categories
  }
  if ($withBody) {
    $body = [string]$m.Body
    if ($body.Length -gt $MaxBodyChars) { $body = $body.Substring(0, $MaxBodyChars) + "`n[Truncated]" }
    $o.body = $body
  } else {
    $o.preview = Get-Preview $m.Body
  }
  return $o
}

function Convert-Event($e) {
  return [ordered]@{
    id        = $e.EntryID
    subject   = $e.Subject
    start     = (Format-Date $e.Start)
    end       = (Format-Date $e.End)
    allDay    = [bool]$e.AllDayEvent
    location  = $e.Location
    organizer = $e.Organizer
    required  = $e.RequiredAttendees
    optional  = $e.OptionalAttendees
    busy      = @('free', 'tentative', 'busy', 'oof', 'workingElsewhere')[[int]$e.BusyStatus]
    recurring = [bool]$e.IsRecurring
    meeting   = ([int]$e.MeetingStatus -ne 0)
    response  = @('none', 'organized', 'tentative', 'accepted', 'declined', 'notResponded')[[int]$e.ResponseStatus]
    preview   = (Get-Preview $e.Body)
  }
}

function Take-Items($items, [int]$count) {
  $out = New-Object System.Collections.ArrayList
  $item = $items.GetFirst()
  while ($null -ne $item -and $out.Count -lt $count) {
    [void]$out.Add($item)
    $item = $items.GetNext()
  }
  return ,$out
}

function Add-Recipients($mail, $list, [int]$type) {
  if ([string]::IsNullOrWhiteSpace($list)) { return }
  foreach ($addr in ($list -split '[,;]')) {
    $a = $addr.Trim()
    if ($a) { $r = $mail.Recipients.Add($a); $r.Type = $type }
  }
}

function Set-Body($mail, $body, $isHtml) {
  if ($null -eq $body) { return }
  if ($isHtml -eq $true -or ($null -eq $isHtml -and $body -match '<html')) {
    $mail.HTMLBody = $body
  } else {
    $mail.Body = $body
  }
}

# Prepend text above the quoted original of a reply/forward, keeping the original's formatting.
function Prepend-Body($mail, $text) {
  if ([string]::IsNullOrEmpty($text)) { return }
  if ($mail.BodyFormat -eq 2) {
    $encoded = [System.Net.WebUtility]::HtmlEncode($text) -replace "`r?`n", '<br>'
    $html = $mail.HTMLBody
    $idx = $html.IndexOf('<body', [StringComparison]::OrdinalIgnoreCase)
    if ($idx -ge 0) {
      $close = $html.IndexOf('>', $idx)
      $mail.HTMLBody = $html.Substring(0, $close + 1) + "<div>$encoded</div><br>" + $html.Substring($close + 1)
      return
    }
  }
  $mail.Body = $text + "`r`n`r`n" + $mail.Body
}

function Resolve-All($mail) {
  if ($mail.Recipients.Count -gt 0 -and -not $mail.Recipients.ResolveAll()) {
    $bad = @()
    foreach ($r in $mail.Recipients) { if (-not $r.Resolved) { $bad += $r.Name } }
    throw "Could not resolve recipient(s): $($bad -join ', ')"
  }
}

# ---------------------------------------------------------------- actions

function Do-ListEmails {
  $ns = $script:Outlook.GetNamespace('MAPI')
  $folder = Get-MailFolder $ns (Get-Arg 'folder' 'inbox')
  $items = $folder.Items
  $items.Sort('[ReceivedTime]', $true)
  $filters = @()
  if (Get-Arg 'unreadOnly' $false) { $filters += '[UnRead] = True' }
  $since = Get-Arg 'sinceDays' $null
  if ($null -ne $since) { $filters += "[ReceivedTime] >= '$(Filter-Date ((Get-Date).Date.AddDays(-[double]$since)))'" }
  if ($filters.Count) { $items = $items.Restrict($filters -join ' AND ') }
  $count = [Math]::Min([int](Get-Arg 'count' 20), 100)
  $list = Take-Items $items $count
  return @{ folder = $folder.Name; emails = @($list | ForEach-Object { Convert-Mail $_ }) }
}

function Do-SearchEmails {
  $ns = $script:Outlook.GetNamespace('MAPI')
  $folder = Get-MailFolder $ns (Get-Arg 'folder' 'inbox')
  $parts = @()
  $q = Get-Arg 'query' ''
  if ($q) {
    $e = Escape-Dasl $q
    $parts += "(""urn:schemas:httpmail:subject"" LIKE '%$e%' OR ""urn:schemas:httpmail:fromname"" LIKE '%$e%' OR ""urn:schemas:httpmail:textdescription"" LIKE '%$e%')"
  }
  $from = Get-Arg 'from' ''
  if ($from) {
    $e = Escape-Dasl $from
    $parts += "(""urn:schemas:httpmail:fromname"" LIKE '%$e%' OR ""urn:schemas:httpmail:fromemail"" LIKE '%$e%')"
  }
  $subject = Get-Arg 'subject' ''
  if ($subject) { $parts += """urn:schemas:httpmail:subject"" LIKE '%$(Escape-Dasl $subject)%'" }
  if (Get-Arg 'unreadOnly' $false) { $parts += """urn:schemas:httpmail:read"" = 0" }
  if (Get-Arg 'hasAttachments' $false) { $parts += """urn:schemas:httpmail:hasattachment"" = 1" }
  $since = Get-Arg 'sinceDays' $null
  if ($null -ne $since) {
    $d = (Get-Date).Date.AddDays(-[double]$since).ToUniversalTime().ToString('yyyy-MM-dd HH:mm')
    $parts += """urn:schemas:httpmail:datereceived"" >= '$d'"
  }
  $items = $folder.Items
  $items.Sort('[ReceivedTime]', $true)
  if ($parts.Count) { $items = $items.Restrict('@SQL=' + ($parts -join ' AND ')) }
  $count = [Math]::Min([int](Get-Arg 'count' 20), 100)
  $list = Take-Items $items $count
  return @{ folder = $folder.Name; emails = @($list | ForEach-Object { Convert-Mail $_ }) }
}

function Get-ItemById {
  $id = Get-Arg 'id' ''
  if (-not $id) { throw 'id is required.' }
  return $script:Outlook.GetNamespace('MAPI').GetItemFromID($id)
}

function Do-ReadEmail {
  $m = Get-ItemById
  $o = Convert-Mail $m $true
  $names = @()
  foreach ($a in $m.Attachments) { $names += $a.FileName }
  $o.attachmentNames = $names
  return $o
}

function Do-MarkRead {
  $m = Get-ItemById
  $m.UnRead = -not [bool](Get-Arg 'isRead' $true)
  $m.Save()
  return @{ id = $m.EntryID; unread = [bool]$m.UnRead }
}

function New-Mail {
  # Create in the selected mailbox's Drafts so it is owned by, and sent from, that account.
  $mail = (Get-Default 16).Items.Add(0)
  Set-SendAccount $mail
  $mail.Subject = Get-Arg 'subject' ''
  Add-Recipients $mail (Get-Arg 'to' '') 1
  Add-Recipients $mail (Get-Arg 'cc' '') 2
  Add-Recipients $mail (Get-Arg 'bcc' '') 3
  Set-Body $mail (Get-Arg 'body' '') (Get-Arg 'isHtml' $null)
  $imp = Get-Arg 'importance' 'normal'
  $mail.Importance = @{ low = 0; normal = 1; high = 2 }[$imp]
  return $mail
}

function Do-SendEmail {
  $mail = New-Mail
  if ($mail.Recipients.Count -eq 0) { throw 'At least one recipient (to) is required.' }
  Resolve-All $mail
  $subject = $mail.Subject
  $mail.Send()
  return @{ sent = $true; subject = $subject }
}

function Do-DraftEmail {
  $mail = New-Mail
  $mail.Save()
  return @{ saved = $true; id = $mail.EntryID; subject = $mail.Subject }
}

function Do-Reply {
  $m = Get-ItemById
  if (Get-Arg 'replyAll' $false) { $r = $m.ReplyAll() } else { $r = $m.Reply() }
  Set-SendAccount $r
  Add-Recipients $r (Get-Arg 'cc' '') 2
  Prepend-Body $r (Get-Arg 'body' '')
  if (Get-Arg 'draftOnly' $false) {
    $r.Save()
    return @{ draft = $true; id = $r.EntryID; subject = $r.Subject }
  }
  Resolve-All $r
  $subject = $r.Subject
  $r.Send()
  return @{ sent = $true; subject = $subject }
}

function Do-Forward {
  $m = Get-ItemById
  $f = $m.Forward()
  Set-SendAccount $f
  Add-Recipients $f (Get-Arg 'to' '') 1
  if ($f.Recipients.Count -eq 0) { throw 'At least one recipient (to) is required.' }
  Prepend-Body $f (Get-Arg 'comment' '')
  if (Get-Arg 'draftOnly' $false) {
    $f.Save()
    return @{ draft = $true; id = $f.EntryID; subject = $f.Subject }
  }
  Resolve-All $f
  $subject = $f.Subject
  $f.Send()
  return @{ sent = $true; subject = $subject }
}

function Do-ListAttachments {
  $m = Get-ItemById
  $list = @()
  $i = 1
  foreach ($a in $m.Attachments) {
    $list += [ordered]@{ index = $i; name = $a.FileName; size = [int]$a.Size; type = [int]$a.Type }
    $i++
  }
  return @{ subject = $m.Subject; attachments = $list }
}

function Do-ReadAttachment {
  $m = Get-ItemById
  $index = [int](Get-Arg 'index' 0)
  if ($index -lt 1 -or $index -gt $m.Attachments.Count) { throw "index must be between 1 and $($m.Attachments.Count)." }
  $a = $m.Attachments.Item($index)
  $name = [string]$a.FileName
  $ext = [IO.Path]::GetExtension($name).ToLower()
  $info = [ordered]@{ name = $name; size = [int]$a.Size }
  if ($TextExtensions -notcontains $ext) {
    $info.text = $null
    $info.note = "This file type can't be shown as text. Only txt, csv, tsv, md, json, xml, ics, log and html attachments can be read."
    return $info
  }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("outlook-mcp-" + [guid]::NewGuid().ToString() + $ext)
  try {
    $a.SaveAsFile($tmp)
    $text = [IO.File]::ReadAllText($tmp)
  } finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Force }
  }
  if ($ext -eq '.htm' -or $ext -eq '.html') {
    $text = $text -replace '(?is)<(script|style)[^>]*>.*?</\1>', ''
    $text = $text -replace '<[^>]+>', ' '
    $text = [System.Net.WebUtility]::HtmlDecode($text) -replace '[ \t]+', ' '
  }
  if ($text.Length -gt $MaxAttachmentChars) { $text = $text.Substring(0, $MaxAttachmentChars); $info.truncated = $true }
  $info.text = $text
  return $info
}

function Do-ListEvents {
  $ns = $script:Outlook.GetNamespace('MAPI')
  $cal = Get-Default 9
  $start = Parse-Date (Get-Arg 'startDateTime' $null)
  if ($null -eq $start) { $start = (Get-Date).Date }
  $end = Parse-Date (Get-Arg 'endDateTime' $null)
  if ($null -eq $end) { $end = $start.AddDays(7) }
  if ($end -le $start) { throw 'endDateTime must be after startDateTime.' }
  $items = $cal.Items
  $items.Sort('[Start]')
  $items.IncludeRecurrences = $true
  $items = $items.Restrict("[Start] < '$(Filter-Date $end)' AND [End] > '$(Filter-Date $start)'")
  $count = [Math]::Min([int](Get-Arg 'count' 50), 200)
  $list = Take-Items $items $count
  return @{ start = (Format-Date $start); end = (Format-Date $end); events = @($list | ForEach-Object { Convert-Event $_ }) }
}

function Apply-EventFields($appt, [bool]$isNew) {
  $v = Get-Arg 'subject' $null;  if ($null -ne $v) { $appt.Subject = $v }
  $v = Get-Arg 'start' $null;    if ($null -ne $v) { $appt.Start = Parse-Date $v }
  $v = Get-Arg 'end' $null;      if ($null -ne $v) { $appt.End = Parse-Date $v }
  $v = Get-Arg 'location' $null; if ($null -ne $v) { $appt.Location = $v }
  $v = Get-Arg 'body' $null;     if ($null -ne $v) { $appt.Body = $v }
  $v = Get-Arg 'isAllDay' $null; if ($null -ne $v) { $appt.AllDayEvent = [bool]$v }
  $v = Get-Arg 'showAs' $null
  if ($null -ne $v) { $appt.BusyStatus = @{ free = 0; tentative = 1; busy = 2; oof = 3; workingElsewhere = 4 }[$v] }
  $v = Get-Arg 'reminderMinutesBeforeStart' $null
  if ($null -ne $v) { $appt.ReminderSet = $true; $appt.ReminderMinutesBeforeStart = [int]$v }
  $v = Get-Arg 'categories' $null; if ($null -ne $v) { $appt.Categories = $v }
}

function Do-CreateEvent {
  if (-not (Get-Arg 'subject' $null) -or -not (Get-Arg 'start' $null) -or -not (Get-Arg 'end' $null)) {
    throw 'subject, start and end are required.'
  }
  # Create in the selected mailbox's own calendar, not the profile default.
  $appt = (Get-Default 9).Items.Add(1)
  Set-SendAccount $appt
  Apply-EventFields $appt $true
  $attendees = @(Get-Arg 'attendees' @())
  if ($attendees.Count -gt 0) {
    $appt.MeetingStatus = 1
    foreach ($a in $attendees) { if ($a) { $r = $appt.Recipients.Add([string]$a); $r.Type = 1 } }
    Resolve-All $appt
    $appt.Save()
    $id = $appt.EntryID
    $appt.Send()
    return @{ created = $true; invited = $attendees.Count; id = $id; event = (Convert-Event $appt) }
  }
  $appt.Save()
  return @{ created = $true; id = $appt.EntryID; event = (Convert-Event $appt) }
}

function Do-UpdateEvent {
  $appt = Get-ItemById
  Apply-EventFields $appt $false
  $attendees = Get-Arg 'attendees' $null
  if ($null -ne $attendees) {
    foreach ($a in @($attendees)) { if ($a) { $r = $appt.Recipients.Add([string]$a); $r.Type = 1 } }
    if ($appt.Recipients.Count -gt 0) { $appt.MeetingStatus = 1 }
  }
  $appt.Save()
  $sent = $false
  if ([int]$appt.MeetingStatus -eq 1 -and (Get-Arg 'sendUpdate' $true)) {
    Resolve-All $appt
    $appt.Send()
    $sent = $true
  }
  return @{ updated = $true; updateSent = $sent; event = (Convert-Event $appt) }
}

function Do-DeleteEvent {
  $appt = Get-ItemById
  $subject = $appt.Subject
  if ([int]$appt.MeetingStatus -eq 1) {
    # Organizer: cancel the meeting and notify attendees.
    $appt.MeetingStatus = 5
    $appt.Send()
  }
  $appt.Delete()
  return @{ deleted = $true; subject = $subject }
}

function Do-RespondEvent {
  $appt = Get-ItemById
  $resp = @{ accept = 3; tentative = 2; decline = 4 }[(Get-Arg 'response' 'accept')]
  if ($null -eq $resp) { throw "response must be accept, tentative or decline." }
  $r = $appt.Respond($resp, $true)
  $comment = Get-Arg 'comment' ''
  if ($null -ne $r) {
    if ($comment) { $r.Body = $comment }
    if (Get-Arg 'sendResponse' $true) { $r.Send() } else { $r.Close(1) }
  }
  return @{ responded = (Get-Arg 'response' 'accept'); subject = $appt.Subject }
}

function Do-FreeBusy {
  # Returns availability strings ('0' free, '1' tentative, '2' busy, '3' oof, '4' elsewhere)
  # starting at local midnight of startDate, one character per intervalMinutes.
  $ns = $script:Outlook.GetNamespace('MAPI')
  $start = Parse-Date (Get-Arg 'startDate' $null)
  if ($null -eq $start) { $start = (Get-Date).Date }
  $start = $start.Date
  $interval = [int](Get-Arg 'intervalMinutes' 30)
  $people = @(Get-Arg 'attendees' @())
  $myAddress = $script:Mbx.Address
  $results = @()
  foreach ($addr in @($myAddress) + $people) {
    if (-not $addr) { continue }
    try {
      $r = $ns.CreateRecipient([string]$addr)
      [void]$r.Resolve()
      $fb = $r.FreeBusy($start, $interval, $true)
      $results += [ordered]@{ who = [string]$addr; view = [string]$fb }
    } catch {
      $results += [ordered]@{ who = [string]$addr; error = $_.Exception.Message }
    }
  }
  return @{ start = (Format-Date $start); interval = $interval; schedules = $results }
}

function Do-Whoami {
  $ns = $script:Ns
  $stores = @(); foreach ($st in $ns.Stores) { $stores += [string]$st.DisplayName }
  $defaultStore = $null; try { $defaultStore = [string]$ns.DefaultStore.DisplayName } catch {}
  return @{
    name = $ns.CurrentUser.Name
    address = $script:Mbx.Address
    mailbox = $(if ($null -ne $script:Mbx.Store) { [string]$script:Mbx.Store.DisplayName } else { $defaultStore })
    usingProfileDefault = ($null -eq $script:Mbx.Store)
    profileDefaultStore = $defaultStore
    stores = $stores
    outlookVersion = $script:Outlook.Version
  }
}

# ---------------------------------------------------------------- dispatch

try {
  $script:A = $null
  if ($InputJson) { $script:A = $InputJson | ConvertFrom-Json }
  $script:Outlook = Get-Outlook
  $script:Ns = $script:Outlook.GetNamespace('MAPI')
  $script:Mbx = Select-Mailbox $script:Ns
  $result = switch ($Action) {
    'whoami'           { Do-Whoami }
    'list-emails'      { Do-ListEmails }
    'search-emails'    { Do-SearchEmails }
    'read-email'       { Do-ReadEmail }
    'mark-as-read'     { Do-MarkRead }
    'send-email'       { Do-SendEmail }
    'draft-email'      { Do-DraftEmail }
    'reply-email'      { Do-Reply }
    'forward-email'    { Do-Forward }
    'list-attachments' { Do-ListAttachments }
    'read-attachment'  { Do-ReadAttachment }
    'list-events'      { Do-ListEvents }
    'create-event'     { Do-CreateEvent }
    'update-event'     { Do-UpdateEvent }
    'delete-event'     { Do-DeleteEvent }
    'respond-event'    { Do-RespondEvent }
    'free-busy'        { Do-FreeBusy }
    default            { throw "Unknown action '$Action'." }
  }
  [Console]::Out.Write((@{ ok = $true; result = $result } | ConvertTo-Json -Depth 8 -Compress))
} catch {
  [Console]::Out.Write((@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
}
