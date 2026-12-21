import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, BookOpen, ChevronRight, FileText, LogOut, NotebookPen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from './api';
import { Modal } from './Modal';

const NoteEditor = lazy(() => import('./NoteEditor'));

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark"><NotebookPen size={19} aria-hidden="true" /></span>
      <span>Notes App</span>
    </div>
  );
}

function AuthLayout({ title, description, children }) {
  return (
    <main className="auth">
      <section className="auth-art">
        <Brand />
        <div className="artwork" aria-hidden="true">
          <div className="orbit outer" /><div className="orbit inner" />
          <div className="notebook-cover"><BookOpen size={73} strokeWidth={1.1} /></div>
        </div>
        <div className="auth-caption"><p>Your private notebook</p></div>
      </section>
      <section className="auth-pane" aria-labelledby="auth-heading">
        <div className="auth-form-wrap">
          <div className="mobile-brand"><Brand /></div>
          <h1 id="auth-heading">{title}</h1>
          <p>{description}</p>
          {children}
        </div>
      </section>
    </main>
  );
}

function PasswordRecovery({ token, onBack }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const resetting = token !== undefined;
  const action = resetting ? 'Save new password' : 'Send reset link';

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError('');
    if (resetting && fields.get('password') !== fields.get('confirmPassword')) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      if (resetting) {
        await api.resetPassword(token, fields.get('password'));
        onBack(true);
      } else {
        const { message } = await api.forgotPassword(fields.get('email'));
        setNotice(message);
      }
    } catch (error_) {
      setError(error_.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title={resetting ? 'Set a new password' : 'Reset your password'}
      description={resetting ? 'Choose a new password for your Notes App account.' : 'Enter your email to request a password reset link.'}>
      {notice ? <output className="auth-notice">{notice}</output> : (
        <form onSubmit={submit}>
          {resetting ? (
            <>
              <label>New password<input name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="At least 8 characters" /></label>
              <label>Confirm new password<input name="confirmPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password" /></label>
            </>
          ) : (
            <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" /></label>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button primary auth-submit" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : action} <ArrowRight size={17} aria-hidden="true" />
          </button>
        </form>
      )}
      <p className="auth-switch"><button type="button" className="text-button" disabled={busy} onClick={() => onBack(false)}>Back to log in</button></p>
    </AuthLayout>
  );
}

function AuthScreen({ onAuthenticated, notice }) {
  const [signUp, setSignUp] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const action = signUp ? 'Sign up' : 'Log in';

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      const { user } = await (signUp ? api.signUp(fields) : api.login(fields));
      onAuthenticated(user);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (forgot) return <PasswordRecovery onBack={() => setForgot(false)} />;

  return (
    <AuthLayout title={signUp ? 'Create your account' : 'Welcome back'}
      description={signUp ? 'Create an account to keep your notes private.' : 'Sign in to access your notes.'}>
      {!signUp && notice && <output className="auth-notice">{notice}</output>}
      <form key={signUp ? 'signup' : 'login'} onSubmit={submit}>
        {signUp && <label>Name<input name="name" autoComplete="name" required maxLength={80} placeholder="Your name" /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" /></label>
        <label>Password<input name="password" type="password" autoComplete={signUp ? 'new-password' : 'current-password'} required minLength={signUp ? 8 : undefined} maxLength={128} placeholder={signUp ? 'At least 8 characters' : 'Your password'} /></label>
        {!signUp && <button type="button" className="text-button forgot-link" disabled={busy} onClick={() => { setError(''); setForgot(true); }}>Forgot password?</button>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary auth-submit" disabled={busy} type="submit">
          {busy ? 'Please wait…' : action} <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className="auth-switch">
        {signUp ? 'Already have an account?' : 'Need an account?'}{' '}
        <button type="button" className="text-button" disabled={busy} onClick={() => { setSignUp(!signUp); setError(''); }}>
          {signUp ? 'Log in' : 'Sign up'}
        </button>
      </p>
    </AuthLayout>
  );
}

function excerpt(content) {
  const text = new DOMParser().parseFromString(content.replace(/<\/(?:p|h[23]|li|blockquote)>|<br(?: \/)?>/gi, ' '), 'text/html').body.textContent;
  return text.trim() || 'Empty note';
}

const formatDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function Avatar({ name }) {
  return <span className="avatar" aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</span>;
}

function Profile({ user, onClose, onLogout, onProfileUpdated, onSignOut, busy, error }) {
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(user.email);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const nameInput = useRef(null);
  const editButton = useRef(null);
  const changingEmail = email.trim().toLowerCase() !== user.email;
  const locked = busy || saving;

  useEffect(() => {
    const target = editing ? nameInput : editButton;
    target.current?.focus({ preventScroll: true });
  }, [editing]);

  function editProfile() {
    setEmail(user.email);
    setSaveError('');
    setSaved(false);
    setEditing(true);
  }

  async function saveProfile(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setSaveError('');
    setSaving(true);
    try {
      const { user: updated } = await api.updateProfile(fields);
      onProfileUpdated(updated);
      setEditing(false);
      setSaved(true);
    } catch (error_) {
      if (error_.status === 401) onSignOut();
      else setSaveError(error_.message);
    } finally {
      setSaving(false);
    }
  }

  function closeProfile() {
    if (!locked) onClose();
  }

  return (
    <Modal className="profile-dialog" title="profile-title" onClose={closeProfile}>
      <div className="dialog-header">
        <h2 id="profile-title">{editing ? 'Edit profile' : 'Profile'}</h2>
        <button className="icon-button" aria-label="Close profile" disabled={locked} onClick={closeProfile}><X size={20} aria-hidden="true" /></button>
      </div>
      {editing ? (
        <form className="profile-form" onSubmit={saveProfile}>
          <label>Name<input ref={nameInput} name="name" defaultValue={user.name} required maxLength={80} autoComplete="name" disabled={saving} /></label>
          <label>Email<input name="email" type="email" value={email} required maxLength={254} autoComplete="email" disabled={saving} onChange={(event) => setEmail(event.target.value)} /></label>
          {changingEmail && (
            <div className="profile-field">
              <label htmlFor="profile-current-password">Current password</label>
              <input id="profile-current-password" name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" disabled={saving} aria-describedby="email-change-help" />
              <small id="email-change-help">You will use the new email next time you log in.</small>
            </div>
          )}
          {saveError && <p className="error" role="alert">{saveError}</p>}
          <div className="actions">
            <button type="button" className="button secondary" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
            <button type="submit" className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      ) : (
        <>
          <dl className="account-details">
            <div><dt>Name</dt><dd>{user.name}</dd></div>
            <div><dt>Email</dt><dd>{user.email}</dd></div>
          </dl>
          {saved && <output className="profile-notice">Profile updated.</output>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions profile-actions">
            <button className="button secondary logout" onClick={onLogout} disabled={busy}>
              <LogOut size={16} aria-hidden="true" /> {busy ? 'Logging out…' : 'Log out'}
            </button>
            <button ref={editButton} className="button primary" onClick={editProfile} disabled={busy}><Pencil size={16} aria-hidden="true" /> Edit profile</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Dashboard({ user, onSignOut, onProfileUpdated }) {
  const [notes, setNotes] = useState(null);
  const [listError, setListError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);

  function handleError(failure) {
    if (failure.status === 401) onSignOut();
    else setDialogError(failure.message);
  }

  function openDialog(setDialog, value) {
    setDialogError('');
    setDialog(value);
  }

  useEffect(() => {
    let active = true;
    api.listNotes().then(({ notes }) => {
      if (active) setNotes(notes);
    }).catch((failure) => {
      if (!active) return;
      if (failure.status === 401) onSignOut();
      else setListError(failure.message);
    });
    return () => { active = false; };
  }, [refresh, onSignOut]);

  async function saveNote(fields) {
    try {
      const { note } = editing.id ? await api.updateNote(editing.id, fields) : await api.createNote(fields);
      setNotes((current) => [note, ...current.filter((item) => item.id !== note.id)]);
      setEditing(null);
    } catch (failure) {
      if (failure.status === 401) onSignOut();
      throw failure;
    }
  }

  async function deleteNote() {
    setBusy(true);
    setDialogError('');
    try {
      try {
        await api.deleteNote(pendingDelete.id);
      } catch (failure) {
        if (failure.status !== 404) throw failure;
      }
      setNotes((current) => current.filter(({ id }) => id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (failure) {
      handleError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setDialogError('');
    try {
      await api.logout();
      onSignOut();
    } catch (failure) {
      handleError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Workspace">
          <a href="#all-notes" aria-current="page" className="nav-current"><BookOpen size={18} aria-hidden="true" /> All notes</a>
        </nav>
        <div className="profile">
          <button className="profile-button" aria-label="Open profile" aria-haspopup="dialog" onClick={() => openDialog(setProfileOpen, true)}>
            <Avatar name={user.name} />
            <span className="profile-copy"><strong>{user.name}</strong><small>Profile</small></span>
            <ChevronRight className="profile-arrow" size={16} aria-hidden="true" />
          </button>
        </div>
      </aside>
      <main className="dashboard" id="all-notes">
        <header className="dashboard-header">
          <div>
            <h1>All notes</h1>
            {notes !== null && <p>{notes.length} {notes.length === 1 ? 'note' : 'notes'}</p>}
          </div>
          <button className="button primary" disabled={notes === null} onClick={() => setEditing({})}><Plus size={18} aria-hidden="true" /> New note</button>
        </header>
        {listError && <div className="error" role="alert">{listError}<button className="text-button" onClick={() => { setListError(''); setRefresh((value) => value + 1); }}>Retry</button></div>}
        {!listError && notes === null && <output className="status">Loading your notes…</output>}
        {notes?.length === 0 && (
          <section className="empty">
            <span className="empty-icon"><FileText size={27} strokeWidth={1.5} aria-hidden="true" /></span>
            <h2>No notes yet</h2>
            <p>Create a note to start your notebook.</p>
            <button className="button primary" onClick={() => setEditing({})}><Plus size={17} aria-hidden="true" /> Create a note</button>
          </section>
        )}
        {notes?.length > 0 && (
          <ul className="note-grid" aria-label="Notes">
            {notes.map((note) => (
              <li key={note.id} className="note-card">
                <button className="open-note" onClick={() => setEditing(note)}>
                  <span className="note-top"><FileText size={19} aria-hidden="true" /><ArrowUpRight size={18} aria-hidden="true" /></span>
                  <strong>{note.title}</strong>
                  <span className="excerpt">{excerpt(note.content)}</span>
                  <time dateTime={note.updatedAt}>{formatDate.format(new Date(note.updatedAt))}</time>
                </button>
                <button className="icon-button delete-note" aria-label={'Delete ' + note.title} onClick={() => openDialog(setPendingDelete, note)}><Trash2 size={17} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
      </main>
      {editing && (
        <Suspense fallback={<p className="editor-loading" role="status">Opening the editor…</p>}>
          <NoteEditor note={editing} onCancel={() => setEditing(null)} onSave={saveNote} />
        </Suspense>
      )}
      {pendingDelete && (
        <Modal className="delete-dialog" title="delete-title" onClose={() => { if (!busy) setPendingDelete(null); }}>
          <h2 id="delete-title">Delete this note?</h2>
          <p>“{pendingDelete.title}” will be permanently deleted.</p>
          {dialogError && <p className="error" role="alert">{dialogError}</p>}
          <div className="actions">
            <button className="button secondary" disabled={busy} onClick={() => setPendingDelete(null)}>Cancel</button>
            <button className="button danger" disabled={busy} onClick={deleteNote}>{busy ? 'Deleting…' : 'Delete note'}</button>
          </div>
        </Modal>
      )}
      {profileOpen && (
        <Profile user={user} busy={busy} error={dialogError} onClose={() => setProfileOpen(false)}
          onLogout={logout} onProfileUpdated={onProfileUpdated} onSignOut={onSignOut} />
      )}
    </div>
  );
}
function readResetToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get('reset');
}

export function App() {
  const [resetToken, setResetToken] = useState(readResetToken);
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const onSignOut = useCallback(() => setUser(null), []);

  useEffect(() => {
    function followResetLink() {
      setResetToken(readResetToken());
    }
    window.addEventListener('hashchange', followResetLink);
    return () => window.removeEventListener('hashchange', followResetLink);
  }, []);

  useEffect(() => {
    if (resetToken !== null) return;
    let active = true;
    api.me().then(({ user }) => {
      if (active) setUser(user);
    }).catch((failure) => {
      if (!active) return;
      if (failure.status === 401) setUser(null);
      else setError(failure.message);
    });
    return () => { active = false; };
  }, [retry, resetToken]);

  function leaveReset(completed) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (completed) {
      setNotice('Password updated. Log in with your new password.');
      setUser(null);
    }
    setResetToken(null);
  }

  if (resetToken !== null) return <PasswordRecovery key={resetToken} token={resetToken} onBack={leaveReset} />;

  if (user === undefined) {
    return (
      <main className="loading">
        <Brand />
        {error ? <div className="error" role="alert">{error}<button className="text-button" onClick={() => { setError(''); setRetry((value) => value + 1); }}>Retry</button></div>
          : <p role="status">Opening your notebook…</p>}
      </main>
    );
  }
  return user ? <Dashboard user={user} onSignOut={onSignOut} onProfileUpdated={setUser} /> : <AuthScreen notice={notice} onAuthenticated={(account) => { setNotice(''); setUser(account); }} />;
}
