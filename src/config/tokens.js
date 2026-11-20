const tokenTypes = {
  ACCESS: 'access',
  REFRESH: 'refresh',
  RESET_PASSWORD: 'resetPassword',
  TWO_FACTOR: 'twoFactor', // short-lived: password ok, waiting for the 2FA code
};

module.exports = { tokenTypes };
