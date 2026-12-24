# Writes files.json in each folder under data\ (the list of files the page may read there).
# GitHub Pages cannot list a folder, so the page reads this list instead.
# The map data itself is not copied here: every file of the same folder in the DrawMapWeb2 site
# (PreviousVersions\DrawMapWeb2\data\<name> on this computer, published at /DrawMapWeb2/data/<name>/) is listed with its url there.
# Files kept here (such as this site's own DrawMap_LinesAndPoints.txt) are listed as they are
# and win over a DrawMapWeb2 file of the same name.
# A Shape file read from there also has its hash (the first 16 characters of its SHA-256), by which js\worker.js knows whether
# the copy it keeps on the phone is current.
# Run it after adding, removing or replacing files here or in DrawMapWeb2\data.
param(
    [string]$Root = (Join-Path $PSScriptRoot '..\data'),
    [string]$Shared = (Join-Path $PSScriptRoot '..\..\PreviousVersions\DrawMapWeb2\data')
)

Get-ChildItem -LiteralPath $Root -Directory | ForEach-Object {
    $dir = $_
    $seen = @{}
    $items = New-Object System.Collections.ArrayList
    foreach ($f in Get-ChildItem -LiteralPath $dir.FullName -File | Where-Object { $_.Name -ne 'files.json' } | Sort-Object Name) {
        $seen[$f.Name.ToLowerInvariant()] = $true
        [void]$items.Add([ordered]@{ name = $f.Name; kind = 'file'; size = $f.Length })
    }
    $shared = Join-Path $Shared $dir.Name
    $linked = 0
    if (Test-Path -LiteralPath $shared -PathType Container) {
        foreach ($f in Get-ChildItem -LiteralPath $shared -File | Where-Object { $_.Name -ne 'files.json' } | Sort-Object Name) {
            if ($seen.ContainsKey($f.Name.ToLowerInvariant())) { continue }
            $url = '/DrawMapWeb2/data/' + [Uri]::EscapeDataString($dir.Name) + '/' + [Uri]::EscapeDataString($f.Name)
            $item = [ordered]@{ name = $f.Name; kind = 'file'; size = $f.Length; url = $url }
            if ($f.Extension -eq '.shp') { $item.hash = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant() }
            [void]$items.Add($item)
            $linked++
        }
    }
    $json = if ($items.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($items) -Depth 3 }
    [IO.File]::WriteAllText((Join-Path $dir.FullName 'files.json'), $json, (New-Object Text.UTF8Encoding $false))
    "{0}: {1} files here, {2} read from the DrawMapWeb2 site" -f $dir.Name, ($items.Count - $linked), $linked
}
