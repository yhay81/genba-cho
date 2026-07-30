[CmdletBinding()]
param(
    [switch]$Local
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$SqlPath = Join-Path $PSScriptRoot "product-metrics.sql"
$Wrangler = Join-Path $RepoRoot "node_modules\.bin\wrangler.cmd"
$Target = if ($Local) { "--local" } else { "--remote" }
$Sql = (Get-Content $SqlPath) -join " "

$Output = & $Wrangler d1 execute genba-cho $Target --json --command $Sql
if ($LASTEXITCODE -ne 0) {
    throw "D1 metrics query failed with exit code $LASTEXITCODE"
}

$Payload = ($Output -join [Environment]::NewLine) | ConvertFrom-Json
$Row = $Payload[0].results[0]
if (-not $Row) {
    throw "D1 metrics query returned no result"
}

function Get-Percent {
    param([int]$Numerator, [int]$Denominator)
    if ($Denominator -eq 0) { return $null }
    return [Math]::Round(($Numerator / $Denominator) * 100, 1)
}

$Users = [int]$Row.users
$Creators = [int]$Row.event_creators
$Managers = [int]$Row.status_users

[ordered]@{
    generated_at = (Get-Date).ToUniversalTime().ToString("o")
    service = "genba-cho"
    environment = if ($Local) { "local" } else { "production" }
    funnel = [ordered]@{
        users = $Users
        event_creators = $Creators
        event_editors = [int]$Row.event_editors
        status_users = $Managers
        attendees = [int]$Row.attendees
        reflection_writers = [int]$Row.reflection_writers
        calendar_importers = [int]$Row.calendar_importers
        calendar_exporters = [int]$Row.calendar_exporters
        project_exporters = [int]$Row.project_exporters
        project_importers = [int]$Row.project_importers
        returned = [int]$Row.returned
        active_managers_7d = [int]$Row.active_managers_7d
        five_event_users = [int]$Row.five_event_users
        three_update_users = [int]$Row.three_update_users
        three_day_managers = [int]$Row.three_day_managers
        managers_spanning_7d = [int]$Row.managers_spanning_7d
    }
    rates = [ordered]@{
        create_percent = Get-Percent $Creators $Users
        status_progress_percent = Get-Percent $Managers $Creators
        five_event_percent = Get-Percent ([int]$Row.five_event_users) $Creators
        three_update_percent = Get-Percent ([int]$Row.three_update_users) $Managers
        attendance_percent = Get-Percent ([int]$Row.attendees) $Creators
    }
} | ConvertTo-Json -Depth 4
