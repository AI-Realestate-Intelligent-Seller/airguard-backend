/**
 * What services need to know about "who is doing this, from where".
 * Controllers build it once: service.doThing(args, requestContext(req)).
 */
const normalizeIp = (ip) => (ip ? ip.replace(/^::ffff:/, '') : null); // IPv4-mapped IPv6 → IPv4

const requestContext = (req) => ({
  actor: req.user || null,
  ip: normalizeIp(req.ip),
  userAgent: (req.get?.('user-agent') || '').slice(0, 500) || null,
});

module.exports = requestContext;
