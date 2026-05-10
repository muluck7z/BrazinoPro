const fetch = require('node-fetch');

module.exports = async (req, res) => {
  const { action, address, password, token, messageId } = req.body;

  try {
    if (action === 'generate') {
      const domains = await fetch('https://api.mail.tm/domains').then(r => r.json());
      const domain = domains['hydra:member'][0].domain;
      const addr = address || `${Math.random().toString(36).substring(2, 12)}@${domain}`;
      const pass = password || Math.random().toString(36).substring(2, 12);

      await fetch('https://api.mail.tm/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addr, password: pass })
      });

      const tokenData = await fetch('https://api.mail.tm/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addr, password: pass })
      }).then(r => r.json());

      return res.status(200).json({ address: addr, token: tokenData.token });
    }

    if (action === 'check') {
      const msgs = await fetch('https://api.mail.tm/messages', {
        headers: { 'Authorization': `Bearer ${token}` }
      }).then(r => r.json());
      
      const members = msgs['hydra:member'];
      if (!members || members.length === 0) return res.status(200).json({ messages: [] });

      const latest = members[0];
      const details = await fetch(`https://api.mail.tm/messages/${latest.id}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      }).then(r => r.json());

      return res.status(200).json({ 
        latestId: latest.id,
        text: details.text,
        html: details.html
      });
    }

    res.status(400).json({ error: 'Invalid action' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
