/**
 * Spam guard for public website forms: a hidden "website" field that people
 * never fill in. Bots that do get a normal-looking success response and nothing is saved.
 */
const honeypot = (req, res, next) => {
  if (req.body && typeof req.body.website === 'string' && req.body.website.trim() !== '') {
    return res.status(202).send({ message: 'Thanks! We received your request.' });
  }
  return next();
};

module.exports = { honeypot };
