const { authenticator } = require('otplib');

module.exports = async (req, res) => {
  const { secret } = req.query;
  if (!secret) {
    return res.status(400).json({ error: 'Secret is required' });
  }
  try {
    const token = authenticator.generate(secret);
    res.status(200).json({ token });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate TOTP' });
  }
};
