import express from 'express';
import { OAuth2Client } from 'google-auth-library';

// Add Google OAuth2 routes to the existing Express app
export function addGoogleOAuthRoutes(app: express.Application) {
  // Read Google OAuth credentials from environment variables
  const client_id = process.env.GOOGLE_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET;
  // Skip Google OAuth setup in test/e2e environments if credentials are missing
  if (!client_id || !client_secret) {
    console.log('[INFO] Google OAuth credentials not configured, skipping OAuth routes');
    return;
  }
  const redirect_uris = (process.env.GOOGLE_REDIRECT_URIS || 'http://localhost:3000/auth/google/callback').split(',');
  const redirect_uri = redirect_uris[0];

  // Configure Google OAuth2 client
  const client = new OAuth2Client(client_id, client_secret, redirect_uri);

  // Express route for Google OAuth2 authentication
  app.get('/auth/google', (req, res) => {
    const authUrl = client.generateAuthUrl({
      access_type: 'offline', // Required to get a refresh token
      scope: [
        'https://www.googleapis.com/auth/youtube.upload',
        'https://www.googleapis.com/auth/youtube',
        'https://www.googleapis.com/auth/userinfo.email'
      ]
    });
    res.redirect(authUrl);
  });

  // Express route for Google OAuth2 callback
  app.get('/auth/google/callback', async (req, res) => {
    const { code } = req.query;
    if (typeof code === 'string') {
      try {
        const { tokens } = await client.getToken(code);
        if (tokens.refresh_token) {
          if (process.env.OAUTH_DEBUG_RETURN_TOKEN === 'true') {
            res.json({ refresh_token: tokens.refresh_token });
            return;
          }
          res.redirect('/');
        } else {
          res.status(400).json({ error: 'Refresh token not received' });
        }
      } catch (error) {
        res.status(500).json({ error: 'Failed to get tokens' });
      }
    } else {
      res.status(400).json({ error: 'Invalid code' });
    }
  });
}
