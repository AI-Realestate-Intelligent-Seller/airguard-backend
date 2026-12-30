const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const auth = require('../middlewares/auth');
const catchAsync = require('../utils/catchAsync');
const ApiError = require('../utils/ApiError');
const { sequelize } = require('../models');
const { kohdaData } = require('../utils/kohda-data');

/**
 * Kohda's chat panel (mounted at /api/kohda-panel, outside /api/v1).
 *   GET  /token   signed-in staff → a 10-minute pass for the panel
 *   POST /verify  Kohda's server checks a pass (no sign-in)
 *   POST /data    Kohda's signed data requests (kohda-data.js checks the signature)
 */
const PANEL = 'pnl_WQ2wyMoUSlE_IhFh';
const signingKey = () => crypto.createHash('sha256').update(`kohda-panel:${config.jwt.secret}`).digest();

const router = express.Router();

router.get('/token', auth(), (req, res) => {
  const { user } = req;
  const token = jwt.sign(
    {
      sub: String(user.id),
      name: user.fullName,
      email: user.email,
      role: String(user.role?.name || '').toLowerCase(),
    },
    signingKey(),
    { algorithm: 'HS256', audience: PANEL, expiresIn: 600 }
  );
  res.send({ token });
});

router.post('/verify', (req, res, next) => {
  try {
    const { sub, name, email, role } = jwt.verify(String(req.body?.token || ''), signingKey(), {
      algorithms: ['HS256'],
      audience: PANEL,
    });
    res.send({ sub, name, email, role });
  } catch (e) {
    next(new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token'));
  }
});

// one connection, one transaction: Sequelize's managed transaction commits when work returns and rolls back when it throws
const transaction = (work) =>
  sequelize.transaction((t) =>
    work(async (sql) => {
      const r = await t.connection.query({ text: sql, rowMode: 'array' });
      return { rows: r.rows, columns: (r.fields || []).map((f) => f.name), count: r.rowCount };
    })
  );

router.post(
  '/data',
  catchAsync(async (req, res) => {
    const { status, body } = await kohdaData(req.body, { engine: 'postgresql', transaction });
    res.status(status).json(body);
  })
);

module.exports = router;
