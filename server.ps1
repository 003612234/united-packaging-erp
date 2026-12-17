param([int]$Port = 8090)

$baseDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $baseDir

Add-Type -Path @(
  (Join-Path $baseDir 'src\Models.cs'),
  (Join-Path $baseDir 'src\DataStore.cs'),
  (Join-Path $baseDir 'src\ExcelExporter.cs'),
  (Join-Path $baseDir 'src\AiBillParser.cs'),
  (Join-Path $baseDir 'src\ApiServer.cs')
) -ReferencedAssemblies @('System.Web.Extensions.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll')

$store = New-Object UnitedERP.DataStore($baseDir)
$server = New-Object UnitedERP.ApiServer($store, (Join-Path $baseDir 'web'))
$server.Start($Port)
