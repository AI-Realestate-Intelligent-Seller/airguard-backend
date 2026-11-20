const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const { activityService } = require('../services');

const getActivity = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const result = await activityService.queryActivity(
    pick(query, ['search', 'actorId', 'entityType', 'entityId', 'action', 'from', 'to']),
    pick(query, ['limit', 'page'])
  );
  res.send(result);

    
});

module.exports = { getActivity };
