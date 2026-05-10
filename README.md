# BrazinoPro API

Esta API contém a lógica principal da extensão BrazinoPro para evitar que o código seja roubado.

## Como fazer o deploy no Vercel

1. Instale a CLI do Vercel: `npm i -g vercel`
2. Execute `vercel` na raiz desta pasta.
3. Após o deploy, você receberá uma URL (ex: `https://sua-api.vercel.app`).
4. Abra o arquivo `background.js` da sua extensão e substitua o valor de `API_BASE` pela sua URL, adicionando `/api` ao final.

## Endpoints

- `GET /api/totp?secret=SUA_CHAVE`: Gera o código 2FA.
- `POST /api/mail`: Gerencia e-mails temporários.
- `POST /api/roblox`: Gerencia dados do Roblox.
