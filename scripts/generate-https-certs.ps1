param(
    [string]$LocalIp = '192.168.1.92'
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$certsDirectory = Join-Path $projectRoot 'certs'
$configPath = Join-Path $PSScriptRoot 'openssl-local.cnf'
$opensslPath = 'D:\XAMPP\apache\bin\openssl.exe'

if (-not (Test-Path -LiteralPath $opensslPath)) {
    throw "OpenSSL introuvable : $opensslPath"
}

if ($LocalIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') {
    throw "Adresse IPv4 invalide : $LocalIp"
}

$config = Get-Content -Raw -LiteralPath $configPath
$config = $config.Replace('192.168.1.92', $LocalIp)
$generatedConfig = Join-Path $certsDirectory 'openssl-generated.cnf'

New-Item -ItemType Directory -Path $certsDirectory -Force | Out-Null
Set-Content -LiteralPath $generatedConfig -Value $config -Encoding ascii

$caKey = Join-Path $certsDirectory 'local-ca.key'
$caCertificate = Join-Path $certsDirectory 'local-ca.crt'
$serverKey = Join-Path $certsDirectory 'server.key'
$serverRequest = Join-Path $certsDirectory 'server.csr'
$serverCertificate = Join-Path $certsDirectory 'server.crt'

& $opensslPath genrsa -out $caKey 2048
& $opensslPath req -x509 -new -key $caKey -sha256 -days 3650 `
    -out $caCertificate -subj '/CN=Blind Test Local CA' `
    -config $generatedConfig -extensions local_ca

& $opensslPath genrsa -out $serverKey 2048
& $opensslPath req -new -key $serverKey -out $serverRequest `
    -config $generatedConfig
& $opensslPath x509 -req -in $serverRequest `
    -CA $caCertificate -CAkey $caKey -CAcreateserial `
    -out $serverCertificate -days 825 -sha256 `
    -extfile $generatedConfig -extensions server_certificate

Remove-Item -LiteralPath $serverRequest -Force
Remove-Item -LiteralPath (Join-Path $certsDirectory 'local-ca.srl') `
    -Force -ErrorAction SilentlyContinue

Write-Host ''
Write-Host 'Certificats HTTPS générés.'
Write-Host "PC      : https://localhost:3000"
Write-Host "Téléphone: https://${LocalIp}:3000"
Write-Host ''
Write-Host 'Installe certs\local-ca.crt comme autorité de confiance sur le téléphone.'

