/**
 * The API address, given with or without the trailing /api:
 * https://api.example.com and https://api.example.com/api both work.
 */
export function apiUrlFrom(raw: string | undefined): string {
  const url = (raw?.trim() || 'http://localhost:3001').replace(/\/+$/, '');
  return url.endsWith('/api') ? url : `${url}/api`;
}

export const API_URL = apiUrlFrom(process.env.NEXT_PUBLIC_API_URL);

/** Where uploaded photos are served. Set NEXT_PUBLIC_UPLOADS_URL when they are kept in S3. */
const UPLOADS_URL = process.env.NEXT_PUBLIC_UPLOADS_URL?.replace(/\/+$/, '') || `${API_URL.slice(0, -'/api'.length)}/uploads`;

/** Uploaded photos are stored as a file name, linked ones as a full address. */
export const photoUrl = (photo: string) => (/^https?:\/\//.test(photo) ? photo : `${UPLOADS_URL}/${photo}`);
