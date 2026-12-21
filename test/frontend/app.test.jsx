import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App';
import '../../src/NoteEditor';

configure({ asyncUtilTimeout: 7000 });

const profile = { id: 1, name: 'Ada', email: 'ada@example.test' };
const headers = { 'X-Notes-Client': 'web', 'Content-Type': 'application/json' };

function response(status, data) {
  return { status, ok: status >= 200 && status < 300, json: async () => data };
}

beforeAll(() => {
  // ProseMirror queries layout for the cursor. jsdom provides no layout engine.
  document.elementFromPoint ??= () => null;
  Range.prototype.getClientRects ??= () => [];
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
});

beforeEach(() => { global.fetch = jest.fn(); });
afterEach(() => { delete global.fetch; window.history.replaceState(null, '', '/'); });

test('signs up, displays the profile, signs out and logs back in', async () => {
  fetch.mockResolvedValueOnce(response(401, {}))
    .mockResolvedValueOnce(response(201, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [] }))
    .mockResolvedValueOnce(response(204))
    .mockResolvedValueOnce(response(200, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [] }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Sign up' }));
  await user.type(screen.getByLabelText('Name'), 'Ada');
  await user.type(screen.getByLabelText('Email'), profile.email);
  await user.type(screen.getByLabelText('Password'), 'correct horse');
  await user.click(screen.getByRole('button', { name: 'Sign up' }));
  expect(await screen.findByText('No notes yet')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Open profile' }));
  const account = screen.getByRole('dialog', { name: 'Profile' });
  expect(within(account).getByText(profile.name)).toBeVisible();
  expect(within(account).getByText(profile.email)).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/signup', expect.objectContaining({
    method: 'POST', headers, body: JSON.stringify({ name: 'Ada', email: profile.email, password: 'correct horse' }),
  }));
  await user.click(within(account).getByRole('button', { name: 'Log out' }));
  expect(await screen.findByText('Welcome back')).toBeVisible();
  await user.clear(screen.getByLabelText('Email'));
  await user.type(screen.getByLabelText('Email'), profile.email);
  await user.clear(screen.getByLabelText('Password'));
  await user.type(screen.getByLabelText('Password'), 'correct horse');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('No notes yet')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' }));
  expect(fetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({ method: 'POST' }));
});

test('shows a rejected login and keeps the user on the sign-in form', async () => {
  fetch.mockResolvedValueOnce(response(401, {})).mockResolvedValueOnce(response(401, { error: 'Email or password is incorrect.' }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.type(await screen.findByLabelText('Email'), profile.email);
  await user.type(screen.getByLabelText('Password'), 'wrong password');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('edits profile details, requests a password for email changes, and keeps an unsuccessful draft', async () => {
  const renamed = { ...profile, name: 'Ada Lovelace' };
  const updated = { ...renamed, email: 'ada.new@example.test' };
  fetch.mockResolvedValueOnce(response(200, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [] }))
    .mockResolvedValueOnce(response(200, { user: renamed }))
    .mockResolvedValueOnce(response(400, { error: 'Your current password is incorrect.' }))
    .mockResolvedValueOnce(response(200, { user: updated }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Open profile' }));
  await user.click(screen.getByRole('button', { name: 'Edit profile' }));
  await user.clear(screen.getByLabelText('Name', { exact: true }));
  await user.type(screen.getByLabelText('Name', { exact: true }), renamed.name);
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Profile updated.')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ name: renamed.name, email: profile.email }),
  }));

  await user.click(screen.getByRole('button', { name: 'Edit profile' }));
  await user.clear(screen.getByLabelText('Email', { exact: true }));
  await user.type(screen.getByLabelText('Email', { exact: true }), updated.email);
  const password = screen.getByLabelText('Current password');
  expect(password).toBeRequired();
  await user.type(password, 'wrong password');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your current password is incorrect.');
  expect(screen.getByLabelText('Email', { exact: true })).toHaveValue(updated.email);
  await user.clear(password);
  await user.type(password, 'correct horse');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(updated.email)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open profile' })).toHaveTextContent(renamed.name);
  expect(fetch).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ name: renamed.name, email: updated.email, currentPassword: 'correct horse' }),
  }));
});

test('requests a password reset from the login screen', async () => {
  const message = 'If an account exists for that email, a reset link will be sent.';
  fetch.mockResolvedValueOnce(response(401, {})).mockResolvedValueOnce(response(202, { message }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Forgot password?' }));
  await user.type(screen.getByLabelText('Email'), profile.email);
  await user.click(screen.getByRole('button', { name: 'Send reset link' }));
  expect(await screen.findByRole('status')).toHaveTextContent(message);
  expect(fetch).toHaveBeenCalledWith('/api/auth/forgot-password', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ email: profile.email }),
  }));
});

test('sets a new password from the emailed link and returns to login', async () => {
  const token = 'f'.repeat(64);
  window.history.replaceState(null, '', '/#reset=' + token);
  fetch.mockResolvedValueOnce(response(204)).mockResolvedValueOnce(response(401, {}));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.type(screen.getByLabelText('New password', { exact: true }), 'my new password');
  const confirmation = screen.getByLabelText('Confirm new password');
  await user.type(confirmation, 'a different password');
  await user.click(screen.getByRole('button', { name: 'Save new password' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The passwords do not match.');
  expect(fetch).not.toHaveBeenCalled();
  await user.clear(confirmation);
  await user.type(confirmation, 'my new password');
  await user.click(screen.getByRole('button', { name: 'Save new password' }));
  expect(await screen.findByText('Welcome back')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('Password updated.');
  expect(window.location.hash).toBe('');
  expect(fetch).toHaveBeenCalledWith('/api/auth/reset-password', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ token, password: 'my new password' }),
  }));
});

test('creates, reopens and formats a note, cancels an edit, then deletes it', async () => {
  const created = { id: 3, title: 'Meeting', content: '<p>Details</p>', updatedAt: '2026-12-17T12:00:00.000Z' };
  const updated = { ...created, title: 'Plan', content: '<h2>Details</h2>' };
  fetch.mockResolvedValueOnce(response(200, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [] }))
    .mockResolvedValueOnce(response(201, { note: created }))
    .mockResolvedValueOnce(response(200, { note: updated }))
    .mockResolvedValueOnce(response(204));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Create a note' }));
  let dialog = await screen.findByRole('dialog', { name: 'New note' });
  await user.type(within(dialog).getByLabelText('Title'), created.title);
  await user.type(within(dialog).getByRole('textbox', { name: 'Note content' }), 'Details');
  await user.click(within(dialog).getByRole('button', { name: 'Save note' }));
  await user.click(await screen.findByRole('button', { name: /Meeting Details/ }));

  dialog = screen.getByRole('dialog', { name: 'Edit note' });
  const title = within(dialog).getByLabelText('Title');
  expect(title).toHaveValue('Meeting');
  expect(within(dialog).getByRole('textbox', { name: 'Note content' })).toHaveTextContent('Details');
  await user.clear(title);
  await user.type(title, updated.title);
  await user.click(within(dialog).getByRole('button', { name: 'Heading' }));
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Heading' })).toHaveAttribute('aria-pressed', 'true'));
  await user.click(within(dialog).getByRole('button', { name: 'Save note' }));
  await user.click(await screen.findByRole('button', { name: /Plan Details/ }));
  expect(screen.getByRole('heading', { name: 'Details' })).toBeVisible();
  await user.type(screen.getByLabelText('Title'), ' Unsaved');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Plan Unsaved')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Delete Plan' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Plan')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Delete Plan' }));
  await user.click(screen.getByRole('button', { name: 'Delete note' }));
  expect(await screen.findByText('No notes yet')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/notes', expect.objectContaining({ method: 'POST', body: JSON.stringify({ title: created.title, content: created.content }) }));
  expect(fetch).toHaveBeenCalledWith('/api/notes/3', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ title: updated.title, content: updated.content }) }));
  expect(fetch).toHaveBeenCalledWith('/api/notes/3', expect.objectContaining({ method: 'DELETE' }));
  expect(fetch).toHaveBeenCalledTimes(5);
});

test('retries after a connection failure during startup', async () => {
  fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response(401, {}));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not connect');
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Welcome back')).toBeVisible();
});

test('waits for the initial list before allowing note creation', async () => {
  let finishList;
  fetch.mockResolvedValueOnce(response(200, { user: profile }))
    .mockImplementationOnce(() => new Promise((resolve) => { finishList = resolve; }));
  render(<App />);
  expect(await screen.findByText('Loading your notes…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'New note' })).toBeDisabled();
  finishList(response(200, { notes: [] }));
  expect(await screen.findByText('No notes yet')).toBeVisible();
  expect(screen.getByRole('button', { name: 'New note' })).toBeEnabled();
});

test('locks the title and editor during a save and restores the draft on failure', async () => {
  let finishSave;
  fetch.mockResolvedValueOnce(response(200, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [] }))
    .mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve; }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Create a note' }));
  const dialog = await screen.findByRole('dialog', { name: 'New note' });
  const title = within(dialog).getByLabelText('Title');
  const content = within(dialog).getByRole('textbox', { name: 'Note content' });
  await user.type(title, 'Draft');
  await user.type(content, 'Keep this text');
  await user.click(within(dialog).getByRole('button', { name: 'Save note' }));
  expect(title).toBeDisabled();
  expect(content).toHaveAttribute('contenteditable', 'false');
  finishSave(response(500, { error: 'Please try again.' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Please try again.');
  expect(title).toHaveValue('Draft');
  expect(title).toBeEnabled();
  expect(content).toHaveAttribute('contenteditable', 'true');
  expect(content).toHaveTextContent('Keep this text');
});

test('allows retrying a failed delete and removes a note already deleted elsewhere', async () => {
  const note = { id: 4, title: 'Draft', content: '<p>Details</p>', updatedAt: '2026-12-17T12:00:00.000Z' };
  fetch.mockResolvedValueOnce(response(200, { user: profile }))
    .mockResolvedValueOnce(response(200, { notes: [note] }))
    .mockResolvedValueOnce(response(500, { error: 'Please try again.' }))
    .mockResolvedValueOnce(response(404, { error: 'Note not found.' }));
  const user = userEvent.setup({ delay: null });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Delete Draft' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete this note?' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete note' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Please try again.');
  await user.click(within(dialog).getByRole('button', { name: 'Delete note' }));
  expect(await screen.findByText('No notes yet')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
