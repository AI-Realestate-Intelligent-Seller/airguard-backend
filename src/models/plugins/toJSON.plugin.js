/**
 * Strip private attributes when a model instance is serialized (res.send / JSON.stringify).
 * @param {Model} Model
 * @param {string[]} privateFields
 */
const toJSON = (Model, privateFields = []) => {
  // eslint-disable-next-line no-param-reassign
  Model.prototype.toJSON = function () {
    const values = { ...this.get() };
    privateFields.forEach((field) => delete values[field]);
    return values;
  };
};

module.exports = toJSON;
