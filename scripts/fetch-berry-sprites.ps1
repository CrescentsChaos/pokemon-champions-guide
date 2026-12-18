param([string]$Destination = "assets/berry-sprites")

$ErrorActionPreference = "Stop"
$items = Get-Content -Raw "assets/items.json" | ConvertFrom-Json
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
foreach ($item in $items | Where-Object { $_.name -match " Berry$" }) {
    $slug = $item.name.ToLowerInvariant() -replace "[^a-z0-9 ]", "" -replace " +", "-"
    $file = Join-Path $Destination "$slug.png"
    if (Test-Path -LiteralPath $file) { continue }
    $url = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/$slug.png"
    try { Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing }
    catch { Write-Warning "Could not fetch $slug" }
}
