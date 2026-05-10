/**
 * Implementação de TOTP que consome a API externa para maior segurança.
 */
const TOTP = {
  generate: async function(secretBase32) {
    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: "getTotp", secret: secretBase32 }, (res) => {
          resolve(res);
        });
      });
      return response.token || null;
    } catch (e) {
      console.error('Erro ao solicitar TOTP da API:', e);
      return null;
    }
  }
};
