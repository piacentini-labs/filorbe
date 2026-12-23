param([Parameter(Mandatory = $true)][string]$Path)
$mode = if ($env:SIGNING_MODE) { $env:SIGNING_MODE } else { 'none' }
$s = Get-AuthenticodeSignature -FilePath $Path
if ($mode -eq 'none') {
  if ($s.Status -ne 'NotSigned') { Write-Error "Mode none : statut inattendu $($s.Status)"; exit 1 }
  Write-Warning "Binaire NON SIGNÉ (v1, D15) : SmartScreen avertira. SHA-256 à publier avec la version."
} else {
  if ($s.Status -ne 'Valid') { Write-Error "Signature invalide : $($s.Status)"; exit 1 }
  if ($env:EXPECTED_PUBLISHER -and $s.SignerCertificate.Subject -notlike "*$($env:EXPECTED_PUBLISHER)*") { Write-Error 'Éditeur inattendu'; exit 1 }
  if (-not $s.TimeStamperCertificate) { Write-Error 'Horodatage absent'; exit 1 }
  Write-Host "Signature valide : $($s.SignerCertificate.Subject)"
}
Write-Host ("SHA-256 : " + (Get-FileHash -Algorithm SHA256 -Path $Path).Hash)
