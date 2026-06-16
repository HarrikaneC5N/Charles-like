# Certificats HTTPS locaux

Les certificats de ce dossier sont générés localement et ne doivent pas être
envoyés dans Git, en particulier les fichiers `.key`.

Depuis la racine du projet :

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\generate-https-certs.ps1
```

Le script génère notamment :

- `local-ca.crt` : autorité locale à installer comme certificat de confiance ;
- `server.crt` : certificat HTTPS utilisé par Node.js ;
- `server.key` : clé privée du serveur, à ne jamais partager.

