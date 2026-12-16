#Requires -Version 7
# Builds the xpi with deploy.ps1 and uploads it as a new version to addons.thunderbird.net (ATN),
# then waits for the automatic validation. ATN only supports the v4 signing API: the upload is
# automatic, but release notes and notes to reviewer must be entered on the ATN website.
#
# API keys: ATN Developer Hub > Manage API Keys. Store them as user environment variables
# ATN_JWT_ISSUER and ATN_JWT_SECRET (never in this repository).
#
#   pwsh ./upload-atn.ps1            build, upload, wait for validation
#   pwsh ./upload-atn.ps1 -DryRun    build and check keys/version only; uploads nothing
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'

$api = 'https://addons.thunderbird.net/api/v4'
$manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'extension/manifest.json') | ConvertFrom-Json
$version = $manifest.version
$guid = $manifest.browser_specific_settings.gecko.id
$versionUrl = "$api/addons/$([uri]::EscapeDataString($guid))/versions/$version/"

# Fall back to the user scope: processes started before the variables were set do not see them.
function Get-Key([string]$name) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if (-not $value) { $value = [Environment]::GetEnvironmentVariable($name, 'User') }
    if (-not $value) { throw "Environment variable $name is not set (ATN Developer Hub > Manage API Keys)." }
    return $value
}
$issuer = Get-Key 'ATN_JWT_ISSUER'
$secret = Get-Key 'ATN_JWT_SECRET'

function ConvertTo-Base64Url([byte[]]$bytes) {
    [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# A JWT is valid for a single request only, so build a new one every time.
function New-AuthHeader {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $enc = [Text.Encoding]::UTF8
    $head = ConvertTo-Base64Url $enc.GetBytes('{"alg":"HS256","typ":"JWT"}')
    $claims = @{ iss = $issuer; jti = [guid]::NewGuid().ToString(); iat = $now; exp = $now + 60 } | ConvertTo-Json -Compress
    $body = ConvertTo-Base64Url $enc.GetBytes($claims)
    $hmac = [Security.Cryptography.HMACSHA256]::new($enc.GetBytes($secret))
    try { $sig = ConvertTo-Base64Url $hmac.ComputeHash($enc.GetBytes("$head.$body")) } finally { $hmac.Dispose() }
    @{ Authorization = "JWT $head.$body.$sig" }
}

function Invoke-Atn([string]$method, [string]$url, [hashtable]$form) {
    $params = @{ Method = $method; Uri = $url; Headers = (New-AuthHeader); SkipHttpErrorCheck = $true; StatusCodeVariable = 'status' }
    if ($form) { $params.Form = $form }
    $response = Invoke-RestMethod @params
    [pscustomobject]@{ Status = [int]$status; Body = $response }
}

# 1. Keys work?
$account = Invoke-Atn GET "$api/accounts/profile/"
if ($account.Status -ne 200) { throw "API key check failed (HTTP $($account.Status)): $($account.Body | ConvertTo-Json -Compress)" }
Write-Host "Signed in as $($account.Body.username)"

# 2. Version not uploaded yet?
$existing = Invoke-Atn GET $versionUrl
if ($existing.Status -eq 200) {
    throw "Version $version already exists on ATN (valid=$($existing.Body.valid), reviewed=$($existing.Body.reviewed)). Bump the version in manifest.json first."
}
if ($existing.Status -ne 404) { throw "Version check failed (HTTP $($existing.Status)): $($existing.Body | ConvertTo-Json -Compress)" }

# 3. Build.
& (Join-Path $PSScriptRoot 'deploy.ps1')
$xpi = Join-Path $PSScriptRoot ".deploy/label-chips-$version.xpi"

if ($DryRun) {
    Write-Host "Dry run: $guid $version is ready to upload ($xpi). Nothing was uploaded."
    exit 0
}

# 4. Upload. The channel is omitted, so ATN keeps the channel of the latest version (listed).
$upload = Invoke-Atn PUT $versionUrl @{ upload = Get-Item $xpi }
if ($upload.Status -notin 201, 202) { throw "Upload failed (HTTP $($upload.Status)): $($upload.Body | ConvertTo-Json -Compress)" }
Write-Host "Uploaded $version. Waiting for validation..."

# 5. Wait for the automatic validation (up to 10 minutes).
$deadline = (Get-Date).AddMinutes(10)
do {
    Start-Sleep -Seconds 5
    $state = (Invoke-Atn GET $versionUrl).Body
} until ($state.processed -or (Get-Date) -gt $deadline)

if (-not $state.processed) {
    Write-Warning "Validation is still running. Check later: $($state.validation_url)"
}
else {
    $results = $state.validation_results
    Write-Host "Validation: valid=$($state.valid) errors=$($results.errors) warnings=$($results.warnings) notices=$($results.notices)"
    foreach ($message in $results.messages) {
        Write-Host "  [$($message.type)] $($message.message)"
    }
    if (-not $state.valid) { throw "Validation failed. Details: $($state.validation_url)" }
}

$slug = (Invoke-RestMethod "$api/addons/addon/$([uri]::EscapeDataString($guid))/").slug
Write-Host ''
Write-Host 'Next, on the ATN website (not possible through the API):'
Write-Host "  https://addons.thunderbird.net/developers/addon/$slug/versions"
Write-Host "  - Open version $version and fill in the release notes (en, ko, ja) and notes to reviewer."
