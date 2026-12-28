# Offline comparison of two private SQL Editor CSV exports. No database access.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Before,
    [Parameter(Mandatory)][string]$After,
    [Parameter(Mandatory)][ValidateRange(0,2147483647)][int]$ExpectedManagers
)
$ErrorActionPreference = 'Stop'
$metrics = @{
    'Owner count' = 1
    'Managers' = $ExpectedManagers
    'hook public schema usage' = 1
    'staff with Discord identity' = 0
}
$objects = @(
    'players','profiles','matches','match_players','match_bans','match_replays',
    'match_screenshots','match_activity','reward_rolls','reward_reroll_credits',
    'reward_system_settings','reward_admin_audit','reward_catalog','player_universes',
    'league_settings','private.match_attribution','private.replay_accounts',
    'screenshot_cleanup','hero_catalog','staff auth ids'
) + @($metrics.Keys)

function Read-LeaguePreservationExport([string]$Path) {
    $rows = @(Import-Csv -LiteralPath $Path -Encoding UTF8)
    if ($rows.Count -ne $objects.Count -or
        ($rows[0].PSObject.Properties.Name -join ',') -cne 'object_name,rows_seen,checksum') {
        throw 'Expected the full 24-row preservation CSV with its original headers.'
    }
    $values = @{}
    foreach ($row in $rows) {
        $name = $row.object_name
        if (!$name -or $objects -cnotcontains $name -or $values.ContainsKey($name)) {
            throw 'Unexpected or repeated preservation row.'
        }
        if ($row.rows_seen -notmatch '^(0|[1-9][0-9]*)$') { throw "Invalid count for $name" }
        $count = [long]$row.rows_seen
        if ($metrics.ContainsKey($name) -and $count -ne $metrics[$name]) { throw "Unexpected $name" }
        if ($name -eq 'staff auth ids' -and $count -ne (1L + $ExpectedManagers)) { throw 'Staff UUID count mismatch.' }
        $digest = $row.checksum
        if ($metrics.ContainsKey($name) -or $count -eq 0) {
            if ($digest -notin @('','null','\N',$null)) { throw "Expected a null digest for $name" }
            $digest = ''
        } elseif ($digest -cnotmatch '^[0-9a-f]{32}$') {
            throw "Missing or invalid digest for $name"
        }
        $values[$name] = "$count/$digest"
    }
    return $values
}

if ((Resolve-Path -LiteralPath $Before).Path -eq (Resolve-Path -LiteralPath $After).Path) {
    throw 'Choose distinct before and after exports.'
}
$baseline = Read-LeaguePreservationExport $Before
$current = Read-LeaguePreservationExport $After
$changes = @($objects | Where-Object { $baseline[$_] -cne $current[$_] })
if ($changes.Count) { throw "STOP. Changed rows or checksums in $($changes -join ', ')" }
Write-Output 'PASS. All 24 preservation rows match, including staff IDs and expected role counts.'
