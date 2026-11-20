/**
 * Adds a static `paginate(filter, options)` to a Sequelize model.
 *
 * @param {Object} [where] - Sequelize where clause
 * @param {Object} [options]
 * @param {string} [options.sortBy] - "field:desc,otherField:asc" (camelCase attribute names)
 * @param {number} [options.limit=10]
 * @param {number} [options.page=1]
 * @param {Array}  [options.include] - Sequelize include
 * @param {Array}  [options.attributes]
 * @returns {Promise<{results, page, limit, totalPages, totalResults}>}
 */
const paginate = (Model) => {
  // eslint-disable-next-line no-param-reassign
  Model.paginate = async function (where = {}, options = {}) {
    const limit = Math.max(parseInt(options.limit, 10) || 10, 1);
    const page = Math.max(parseInt(options.page, 10) || 1, 1);
    const offset = (page - 1) * limit;

    const attributes = Object.keys(Model.getAttributes());
    let order = [['createdAt', 'DESC']];
    if (options.sortBy) {
      order = options.sortBy
        .split(',')
        .map((part) => {
          const [field, dir] = part.split(':');
          return [field, (dir || 'asc').toUpperCase() === 'DESC' ? 'DESC' : 'ASC'];
        })
        .filter(([field]) => attributes.includes(field)); // ignore unknown fields
      if (!order.length) order = [['createdAt', 'DESC']];
    }

    const { rows, count } = await Model.findAndCountAll({
      where,
      limit,
      offset,
      order,
      distinct: true,
      ...(options.include && { include: options.include }),
      ...(options.attributes && { attributes: options.attributes }),
    });

    return {
      results: rows,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
      totalResults: count,
    };
  };
};

module.exports = paginate;
