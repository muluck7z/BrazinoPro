const fetch = require('node-fetch');

module.exports = async (req, res) => {
  const { action, username, userId, cookie } = req.body;

  try {
    if (action === 'search') {
      const searchRes = await fetch('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernames: [username], excludeBannedUsers: false })
      }).then(r => r.json());

      if (!searchRes.data?.length) return res.status(404).json({ error: 'User not found' });
      const user = searchRes.data[0];

      const [details, thumb, friends, followers] = await Promise.all([
        fetch(`https://users.roblox.com/v1/users/${user.id}`).then(r => r.json()),
        fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=150x150&format=Png&isCircular=false`).then(r => r.json()),
        fetch(`https://friends.roblox.com/v1/users/${user.id}/friends/count`).then(r => r.json()),
        fetch(`https://friends.roblox.com/v1/users/${user.id}/followers/count`).then(r => r.json())
      ]);

      return res.status(200).json({
        id: user.id,
        name: user.name,
        displayName: user.displayName,
        avatar: thumb.data?.[0]?.imageUrl,
        created: details.created,
        description: details.description,
        friendsCount: friends.count,
        followersCount: followers.count
      });
    }

    if (action === 'auth_details') {
      const headers = cookie ? { 'Cookie': `.ROBLOSECURITY=${cookie}` } : {};
      const userRes = await fetch('https://users.roblox.com/v1/users/authenticated', { headers }).then(r => r.json());
      if (!userRes.id) return res.status(401).json({ error: 'Invalid cookie' });

      const [thumb, robux, details] = await Promise.all([
        fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userRes.id}&size=150x150&format=Png&isCircular=false`).then(r => r.json()),
        fetch(`https://economy.roblox.com/v1/users/${userRes.id}/currency`, { headers }).then(r => r.json()),
        fetch(`https://users.roblox.com/v1/users/${userRes.id}`).then(r => r.json())
      ]);

      return res.status(200).json({
        id: userRes.id,
        name: userRes.name,
        displayName: userRes.displayName,
        avatar: thumb.data?.[0]?.imageUrl,
        robux: robux.robux,
        created: details.created
      });
    }

    res.status(400).json({ error: 'Invalid action' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
