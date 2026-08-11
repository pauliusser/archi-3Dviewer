# convert.ps1
# Drag & drop .ply/.spz/.psbin files onto this script, or:
# .\convert.ps1 .\path\to\file.ply

param(
  [Parameter(ValueFromRemainingArguments=$true)]
  [string[]]$Files
)

if ($Files.Count -eq 0) {
  Write-Host "Drag & drop splat files onto this script, or run:"
  Write-Host "  .\convert.ps1 .\path\to\file.ply"
  pause
  exit
}

$SPARK_DIR = "node_modules/@sparkjsdev/spark/rust/build-lod"
$TOOL = "$SPARK_DIR\target\release\build-lod.exe"

# Build tool if needed
if (-not (Test-Path $TOOL)) {
  Write-Host "Building converter (one-time)..."
  Push-Location $SPARK_DIR
  cargo build --release
  Pop-Location
}

# Convert each file
foreach ($File in $Files) {
  Write-Host "Converting: $File"
  & $TOOL $File --quality --rad-chunked
  Write-Host "Done: $File-lod.rad"
}

Write-Host "All done!"
pause