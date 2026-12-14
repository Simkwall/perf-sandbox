# Runs a k6 script and streams its metrics to Grafana Cloud (Prometheus remote write).
# Credentials come from .env (not in git):
#   GRAFANA_PROM_URL=https://prometheus-....grafana.net/api/prom/push
#   GRAFANA_USER=<instance id>
#   GRAFANA_TOKEN=<access policy token with metrics:write>
#
# Usage: .\run-k6.ps1 k6/smoke.js [extra k6 args, e.g. -e MAX_RATE=600]
param(
    [Parameter(Mandatory = $true)][string]$Script,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)

$envFile = Join-Path $PSScriptRoot ".env"
if (-not (Test-Path $envFile)) { throw ".env not found next to run-k6.ps1" }
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*([A-Z_]+)\s*=\s*(.+?)\s*$') {
        Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
}

$env:K6_PROMETHEUS_RW_SERVER_URL = $env:GRAFANA_PROM_URL
$env:K6_PROMETHEUS_RW_USERNAME = $env:GRAFANA_USER
$env:K6_PROMETHEUS_RW_PASSWORD = $env:GRAFANA_TOKEN
# Send trends as native histograms: percentiles are then computed per time window in
# Grafana. The default trend stats are cumulative since the test start and hide the tail.
$env:K6_PROMETHEUS_RW_TREND_AS_NATIVE_HISTOGRAM = "true"
$env:K6_PROMETHEUS_RW_PUSH_INTERVAL = "5s"

# testid separates runs on the dashboard, e.g. "breakpoint-1412-1530"
$name = [IO.Path]::GetFileNameWithoutExtension($Script)
$testid = "$name-$(Get-Date -Format 'ddMM-HHmm')"
Write-Host "testid: $testid"

$k6 = (Get-Command k6 -ErrorAction SilentlyContinue).Source
if (-not $k6) { $k6 = "C:\Program Files\k6\k6.exe" }
& $k6 run -o experimental-prometheus-rw --tag "testid=$testid" @Rest $Script
exit $LASTEXITCODE
