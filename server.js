/**
 * server.js - Updated Render-friendly secure version
 *
 * - Handles SERVICE_ACCOUNT_JSON (env) and writes to file for Firebase Admin
 * - Supports DEV_MODE mock DB
 * - JWT Auth, bcrypt, helmet, rate-limit, CORS
 * - Firestore admin auto-load via env file
 * - Safe for Render, Railway, or Cloud VM
 */

require('dotenv').config();

const express = require('express');
const bodyParser = require('body-parser');
const admin = require('firebase-admin');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Joi = require('joi');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const DEV_MODE = process.env.DEV_MODE === 'true' || process.env.NODE_ENV === 'development';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

let SERVICE_ACCOUNT_PATH = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

// ====== Render-compatible service account loader ======
if (process.env.SERVICE_ACCOUNT_JSON) {
  try {
    const filePath = path.join(__dirname, 'serviceAccountKey.fromenv.json');
    fs.writeFileSync(filePath, process.env.SERVICE_ACCOUNT_JSON, {
      encoding: 'utf8',
      mode: 0o600,
    });
    SERVICE_ACCOUNT_PATH = filePath;
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH = filePath;

    console.info('✔ SERVICE_ACCOUNT_JSON loaded from environment → file saved:', filePath);
  } catch (e) {
    console.error('✖ Failed writing SERVICE_ACCOUNT_JSON:', e);
  }
}
// =======================================================

const app = express();

/* ===== Middleware ===== */
app.use(helmet());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// CORS
app.use(
  cors({
    origin:
      CORS_ORIGIN === '*'
        ? true
        : (origin, cb) => cb(null, origin === CORS_ORIGIN),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// request logger
app.use((req, res, next) => {
  console.info(
    JSON.stringify({
      event: 'http_request',
      method: req.method,
      path: req.path,
      ts: new Date().toISOString(),
    })
  );
  next();
});

// rate limit for auth
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
});
app.use('/api/login', authLimiter);
app.use('/api/signup', authLimiter);

/* ===== Firebase Admin Init ===== */
let useFirestore = false;
let db = null;

if (!DEV_MODE) {
  try {
    if (!SERVICE_ACCOUNT_PATH || !fs.existsSync(SERVICE_ACCOUNT_PATH)) {
      console.error(
        'FATAL: Service account file not found. Set SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH.'
      );
      process.exit(1);
    }

    admin.initializeApp({
      credential: admin.credential.cert(require(SERVICE_ACCOUNT_PATH)),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });

    db = admin.firestore();
    useFirestore = true;
    console.info('✔ Firebase Admin initialized (Firestore ENABLED)');
  } catch (err) {
    console.error('✖ Firebase Admin Init Failed:', err);
    process.exit(1);
  }
} else {
  console.warn('⚠ DEV_MODE active → using in-memory mock DB');
  const { v4: uuidv4 } = require('uuid');

  const _users = new Map();
  const _applications = new Map();

  db = {
    async addUser(obj) {
      const id = uuidv4();
      const now = new Date().toISOString();
      const payload = { id, ...obj, createdAt: now };
      _users.set(id, payload);
      return { id, ...payload };
    },
    async getUserByEmail(email) {
      for (const u of _users.values()) if (u.email === email) return u;
      return null;
    },
    async addApplication(data) {
      const id = uuidv4();
      const now = new Date().toISOString();
      const doc = { id, ...data, createdAt: now };
      _applications.set(id, doc);
      return doc;
    },
    async getApplicationsByUid(uid) {
      const arr = [];
      for (const d of _applications.values()) if (d.uid === uid) arr.push(d);
      return arr.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    getApplicationById(id) {
      return _applications.get(id) || null;
    },
    async updateApplication(id, up) {
      const old = _applications.get(id);
      if (!old) return null;
      const updated = {
        ...old,
        ...up,
        updatedAt: new Date().toISOString(),
      };
      _applications.set(id, updated);
      return updated;
    },
    deleteApplication(id) {
      return _applications.delete(id);
    },
  };
}

/* ===== Helper DB wrappers ===== */
async function getUserByEmail(email) {
  if (!useFirestore) return db.getUserByEmail(email);

  const ref = db.collection('users');
  const snap = await ref.where('email', '==', email).limit(1).get();

  if (snap.empty) return null;

  return { id: snap.docs[0].id, ...snap.docs[0].data() };
}

async function addUserToStore(userObj) {
  if (!useFirestore) return db.addUser(userObj);

  const ref = await db.collection('users').add(userObj);
  const data = (await ref.get()).data();
  return { id: ref.id, ...data };
}

async function addAppToStore(app) {
  if (!useFirestore) return db.addApplication(app);

  const ref = await db.collection('applications').add({
    ...app,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const snap = await ref.get();
  const data = snap.data();

  if (data.createdAt?.toDate)
    data.createdAt = data.createdAt.toDate().toISOString();

  return { id: ref.id, ...data };
}

async function getAppsForUser(uid) {
  if (!useFirestore) return db.getApplicationsByUid(uid);

  const snap = await db
    .collection('applications')
    .where('uid', '==', uid)
    .get();

  const arr = snap.docs.map((d) => {
    const data = d.data();
    if (data.createdAt?.toDate)
      data.createdAt = data.createdAt.toDate().toISOString();
    return { id: d.id, ...data };
  });

  arr.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return arr;
}

async function getAppById(id) {
  if (!useFirestore) return db.getApplicationById(id);

  const ref = db.collection('applications').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;

  const data = snap.data();
  if (data.createdAt?.toDate)
    data.createdAt = data.createdAt.toDate().toISOString();

  return { id: snap.id, ...data };
}

async function updateAppById(id, up) {
  if (!useFirestore) return db.updateApplication(id, up);

  const ref = db.collection('applications').doc(id);
  await ref.update({
    ...up,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const snap = await ref.get();
  const data = snap.data();
  if (data.updatedAt?.toDate)
    data.updatedAt = data.updatedAt.toDate().toISOString();

  return { id: snap.id, ...data };
}

async function deleteAppById(id) {
  if (!useFirestore) return db.deleteApplication(id);

  await db.collection('applications').doc(id).delete();
  return true;
}

/* ===== Utils ===== */
function createToken(p) {
  return jwt.sign(p, JWT_SECRET, { expiresIn: '24h' });
}

function stripSensitive(u) {
  if (!u) return null;
  const { passwordHash, ...safe } = u;
  return safe;
}

/* ===== Validation Schemas ===== */
const signupSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
  name: Joi.string().max(100).allow('', null),
});

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
});

/* ===== Auth Routes ===== */
app.post('/api/signup', async (req, res) => {
  try {
    const { error, value } = signupSchema.validate(req.body);
    if (error)
      return res.status(400).json({ error: error.details[0].message });

    const { email, password, name } = value;
    const existing = await getUserByEmail(email);
    if (existing)
      return res.status(400).json({ error: 'User already exists' });

    const hash = await bcrypt.hash(password, 10);
    const saved = await addUserToStore({
      email,
      name: name || '',
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    });

    const token = createToken({ uid: saved.id, email });
    return res.json({
      token,
      uid: saved.id,
      email: saved.email,
      user: stripSensitive(saved),
    });
  } catch (e) {
    console.error('Signup error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error)
      return res.status(400).json({ error: 'Invalid email or password' });

    const { email, password } = value;
    const user = await getUserByEmail(email);
    if (!user)
      return res.status(400).json({ error: 'Invalid credentials' });

    const ok = await bcrypt.compare(password, user.passwordHash || '');
    if (!ok)
      return res.status(400).json({ error: 'Invalid credentials' });

    const token = createToken({ uid: user.id, email });
    return res.json({ token, uid: user.id, email });
  } catch (e) {
    console.error('Login error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

/* ===== JWT Middleware ===== */
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header)
    return res.status(401).json({ error: 'Missing authorization header' });

  const [bearer, token] = header.split(' ');
  if (bearer !== 'Bearer' || !token)
    return res.status(401).json({ error: 'Invalid auth format' });

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (e) {
    console.warn('JWT verify failed:', e);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/* ===== CRUD Routes ===== */
app.post('/api/apps', auth, async (req, res) => {
  try {
    const { company, role, status, appliedDate, notes } = req.body;

    if (!company || !role)
      return res.status(400).json({ error: 'company and role required' });

    const saved = await addAppToStore({
      uid: req.user.uid,
      company,
      role,
      status: status || 'applied',
      appliedDate: appliedDate || null,
      notes: notes || '',
    });

    return res.json(saved);
  } catch (e) {
    console.error('Create app error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/apps', auth, async (req, res) => {
  try {
    const apps = await getAppsForUser(req.user.uid);
    return res.json(apps);
  } catch (e) {
    console.error('List apps error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/apps/:id', auth, async (req, res) => {
  try {
    const doc = await getAppById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    if (doc.uid !== req.user.uid)
      return res.status(403).json({ error: 'Forbidden' });
    return res.json(doc);
  } catch (e) {
    console.error('Get app error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/apps/:id', auth, async (req, res) => {
  try {
    const doc = await getAppById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    if (doc.uid !== req.user.uid)
      return res.status(403).json({ error: 'Forbidden' });

    const allowed = [
      'company',
      'role',
      'status',
      'appliedDate',
      'notes',
    ];
    const updates = {};
    allowed.forEach((k) => {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    });

    const updated = await updateAppById(req.params.id, updates);
    return res.json(updated);
  } catch (e) {
    console.error('Update app error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/apps/:id', auth, async (req, res) => {
  try {
    const doc = await getAppById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    if (doc.uid !== req.user.uid)
      return res.status(403).json({ error: 'Forbidden' });

    await deleteAppById(req.params.id);
    return res.json({ success: true });
  } catch (e) {
    console.error('Delete app error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

/* ===== Static Frontend ===== */
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ===== Health Check ===== */
app.get('/_health', (req, res) => {
  res.json({
    ok: true,
    mode: DEV_MODE ? 'dev' : 'prod',
    firestore: useFirestore,
  });
});

/* ===== Start Server ===== */
app.listen(PORT, () => {
  console.info(
    JSON.stringify({
      event: 'server_start',
      port: PORT,
      DEV_MODE,
      serviceAccount: SERVICE_ACCOUNT_PATH || 'none',
      ts: new Date().toISOString(),
    })
  );
});
