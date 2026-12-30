const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const auth = require('../middlewares/auth');
const { sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { kohdaData } = require('../utils/kohda-data');

/**
 * Kohda chat panel (mounted at /api/kohda-panel, outside /api/v1).
 *  GET  /token   signed-in staff: a 10-minute pass for the panel
 *  POST /verify  Kohda's server checks a pass (no sign-in)
 *  POST /data    Kohda's signed data requests (no sign-in: kohda-data checks Kohda's signature)
 */
const PANEL = 'pnl_EQh_kEtC8Uf9TukM';
const key = crypto.createHash('sha256').update(`kohda-panel:${config.jwt.secret}`).digest();

const router = express.Router();

router.get('/token', auth(), (req, res) => {
  const { user } = req;
  const token = jwt.sign(
    {
      sub: String(user.id),
      name: user.fullName,
      email: user.email,
      role: (user.role?.name || '').toLowerCase(),
    },
    key,
    { algorithm: 'HS256', audience: PANEL, expiresIn: 600 }
  );
  res.send({ token });
});

router.post('/verify', (req, res, next) => {
  try {
    const claims = jwt.verify(String(req.body?.token || ''), key, { algorithms: ['HS256'], audience: PANEL });
    res.send({ sub: claims.sub, name: claims.name, email: claims.email, role: claims.role });
  } catch (e) {
    next(new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token'));
  }
});

/** One connection, one transaction: commits when work returns, rolls back and rethrows when it throws. */
const transaction = (work) =>
  sequelize.transaction((t) =>
    work(async (sql) => {
      const [rows, result] = await sequelize.query(sql, { transaction: t, raw: true });
      return { rows, columns: (result?.fields || []).map((f) => f.name), count: result?.rowCount };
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
