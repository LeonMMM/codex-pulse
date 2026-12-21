param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('overview', 'side', 'mini', 'pin', 'unpin')]
    [string] $Mode,
    [string] $Url,
    [string] $Title
)

$ErrorActionPreference = 'Stop'
$launched = $false
try {
    if ($Url -and ($Mode -in 'pin', 'unpin' -or
            $Url -cnotmatch '\Ahttp://127\.0\.0\.1:[1-9][0-9]{0,4}/#[A-Za-z0-9._~-]+\z' -or
            ([uri]$Url).Port -gt 65535)) {
        throw 'Expected a local Pulse URL and a layout.'
    }
    if ((-not $Url -or $Title) -and $Title -cnotmatch '\ACodex Pulse \u00b7 [0-9a-fA-F]{8}\z') {
        throw 'Expected a unique Pulse window title.'
    }

    if ($Url) {
        $browser = $null
        foreach ($folder in '\Microsoft\Edge\Application\msedge.exe', '\Google\Chrome\Application\chrome.exe') {
            foreach ($base in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) {
                if ($base -and (Test-Path -LiteralPath "$base$folder" -PathType Leaf)) {
                    $browser = "$base$folder"
                    break
                }
            }
            if ($browser) { break }
        }
        if (-not $browser) { throw 'Microsoft Edge or Google Chrome is required.' }
        $sizes = @{ overview = '1150,840'; side = '380,800'; mini = '430,210' }
        # This is the user-facing application window. Leave the user's browser profile intact.
        Start-Process -FilePath $browser -ArgumentList @(
            "--app=$Url", "--window-size=$($sizes[$Mode])", '--no-first-run', '--no-default-browser-check'
        ) -WindowStyle Normal
        $launched = $true
        if (-not $Title) { exit 0 }
    }

    Add-Type -TypeDefinition (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'window.cs'))
    if (-not [PulseWindow]::Apply($Title, $Mode.ToLowerInvariant(), $launched)) {
        throw 'No unique controllable Pulse window was found.'
    }
    exit 0
}
catch {
    # Never echo the URL fragment (session key) in diagnostics.
    [Console]::Error.WriteLine('Pulse window control unavailable.')
    if ($launched) { exit 2 }
    exit 1
}
