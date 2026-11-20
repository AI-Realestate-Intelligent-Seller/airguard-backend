const catchAsync = require('../utils/catchAsync');
const { adminService } = require('../services');

const getOverview = catchAsync(async (req, res) => {
  res.send(await adminService.getOverview(req.validated.query.days));
});

module.exports = { getOverview };
