import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

export function createPool(databaseUrl) {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'mysql:' || url.pathname.length < 2) {
    throw new Error('DATABASE_URL must be a mysql URL with a database name');
  }
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  const allowPublicKeyRetrieval = local || url.searchParams.get('allowPublicKeyRetrieval') === 'true';
  const pool = mysql.createPool({ uri: databaseUrl, timezone: 'Z', connectionLimit: 10, allowPublicKeyRetrieval });
  pool.on('connection', (connection) => {
    void connection.query("SET SESSION time_zone = '+00:00'", (error) => {
      if (error) connection.destroy();
    });
  });
  return pool;
}

export async function migrate(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
    await pool.query(statement);
  }
}

async function lockUser(connection, userId) {
  const [users] = await connection.execute('SELECT email, password_hash AS passwordHash FROM users WHERE id = ? FOR UPDATE', [userId]);
  return users[0] ?? null;
}

export function createStore(pool) {
  async function rows(sql, params) {
    const [result] = await pool.execute(sql, params);
    return result;
  }

  async function one(sql, params) {
    return (await rows(sql, params))[0] ?? null;
  }

  async function transaction(work) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  return {
    health: () => rows('SELECT 1'),
    async createUser(name, email, passwordHash) {
      const result = await rows('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', [name, email, passwordHash]);
      return { id: result.insertId, name, email };
    },
    findCredentials: (email) => one('SELECT id, name, email, password_hash AS passwordHash FROM users WHERE email = ?', [email]),
    async createSession(tokenHash, userId, expiresAt, passwordHash) {
      await rows('DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP(3)');
      const insert = 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)';
      if (passwordHash === undefined) {
        await rows(insert, [tokenHash, userId, expiresAt]);
        return true;
      }
      return transaction(async (connection) => {
        if ((await lockUser(connection, userId))?.passwordHash !== passwordHash) return false;
        await connection.execute(insert, [tokenHash, userId, expiresAt]);
        return true;
      });
    },
    savePasswordReset(userId, email, tokenHash, expiresAt) {
      return transaction(async (connection) => {
        if ((await lockUser(connection, userId))?.email !== email) return false;
        const [recent] = await connection.execute(
          'SELECT user_id FROM password_resets WHERE user_id = ? AND requested_at > UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE',
          [userId],
        );
        if (recent.length) return false;
        await connection.execute('REPLACE INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [userId, tokenHash, expiresAt]);
        return true;
      });
    },
    async applyPasswordReset(tokenHash, passwordHash) {
      const reset = await one('SELECT user_id AS userId FROM password_resets WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP(3)', [tokenHash]);
      if (!reset) return false;
      return transaction(async (connection) => {
        if (!await lockUser(connection, reset.userId)) return false;
        const [deleted] = await connection.execute(
          'DELETE FROM password_resets WHERE user_id = ? AND token_hash = ? AND expires_at > UTC_TIMESTAMP(3)',
          [reset.userId, tokenHash],
        );
        if (!deleted.affectedRows) return false;
        await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, reset.userId]);
        await connection.execute('DELETE FROM sessions WHERE user_id = ?', [reset.userId]);
        return true;
      });
    },
    updateProfile(user, { name, email }, verifiedPasswordHash) {
      return transaction(async (connection) => {
        const current = await lockUser(connection, user.id);
        if (!current || current.email !== user.email) return null;
        const changedEmail = current.email !== email;
        if (changedEmail && current.passwordHash !== verifiedPasswordHash) return null;
        await connection.execute('UPDATE users SET name = ?, email = ? WHERE id = ?', [name, email, user.id]);
        if (changedEmail) {
          await connection.execute('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
        }
        return { id: user.id, name, email };
      });
    },
    findSession: (tokenHash) => one(
      'SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3)',
      [tokenHash],
    ),
    deleteSession: (tokenHash) => rows('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]),
    listNotes: (userId) => rows(
      'SELECT id, title, content, created_at AS createdAt, updated_at AS updatedAt FROM notes WHERE user_id = ? ORDER BY updated_at DESC, id DESC',
      [userId],
    ),
    getNote: (userId, id) => one(
      'SELECT id, title, content, created_at AS createdAt, updated_at AS updatedAt FROM notes WHERE user_id = ? AND id = ?',
      [userId, id],
    ),
    async createNote(userId, { title, content }) {
      const result = await rows('INSERT INTO notes (user_id, title, content) VALUES (?, ?, ?)', [userId, title, content]);
      return this.getNote(userId, result.insertId);
    },
    async updateNote(userId, id, { title, content }) {
      await rows('UPDATE notes SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND id = ?', [title, content, userId, id]);
      return this.getNote(userId, id);
    },
    async deleteNote(userId, id) {
      const result = await rows('DELETE FROM notes WHERE user_id = ? AND id = ?', [userId, id]);
      return result.affectedRows > 0;
    },
  };
}
