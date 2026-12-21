export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function send(path, method = 'GET', body) {
  const headers = { 'X-Notes-Client': 'web' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch('/api' + path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not connect. Check your connection and try again.');
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new ApiError(response.status, data?.error ?? 'Something went wrong. Please try again.');
  }
  return data;
}

export const api = {
  me: () => send('/auth/me'),
  updateProfile: (fields) => send('/auth/me', 'PATCH', fields),
  signUp: (fields) => send('/auth/signup', 'POST', fields),
  login: (fields) => send('/auth/login', 'POST', fields),
  forgotPassword: (email) => send('/auth/forgot-password', 'POST', { email }),
  resetPassword: (token, password) => send('/auth/reset-password', 'POST', { token, password }),
  logout: () => send('/auth/logout', 'POST'),
  listNotes: () => send('/notes'),
  createNote: (note) => send('/notes', 'POST', note),
  updateNote: (id, note) => send('/notes/' + id, 'PUT', note),
  deleteNote: (id) => send('/notes/' + id, 'DELETE'),
};
