import { OAuth2Client } from 'google-auth-library';

const client_id = process.env.GOOGLE_CLIENT_ID;
const client_secret = process.env.GOOGLE_CLIENT_SECRET;
if (!client_id || !client_secret) throw new Error('Google OAuth credentials missing');
const redirect_uri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback';

// Configure Google OAuth2 client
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

export { getAccessToken, tokens };
