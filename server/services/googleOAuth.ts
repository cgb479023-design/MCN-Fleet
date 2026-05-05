import { OAuth2Client } from 'google-auth-library';

const client_id = process.env.GOOGLE_CLIENT_ID;
const client_secret = process.env.GOOGLE_CLIENT_SECRET;
if (!client_id || !client_secret) throw new Error('Google OAuth credentials missing');
const redirect_uri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback';

const client = new OAuth2Client(client_id, client_secret, redirect_uri);

// In-memory store for tokens (in production, use a database)
const tokens: Record<string, string> = {};

// Function to get access token from refresh token
async function getAccessToken(refreshToken: string) {
  client.setCredentials({ refresh_token: refreshToken });
  const tokenInfo = await client.refreshAccessToken();
  const accessToken = tokenInfo.credentials.access_token;
  if (!accessToken) throw new Error('Google OAuth refresh did not return an access token.');
  return accessToken;
}

// Add Google OAuth2 routes to the existing Express app
function addGoogleOAuthRoutes(app: express.Application) {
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
        const { tokens: oauthTokens } = await client.getToken(code);
        if (oauthTokens.refresh_token) {
          // Store refresh token in memory (in production, store in database)
          tokens['main'] = oauthTokens.refresh_token;
          
          // Redirect to home page or send a JSON response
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

export { getAccessToken, tokens, addGoogleOAuthRoutes };
