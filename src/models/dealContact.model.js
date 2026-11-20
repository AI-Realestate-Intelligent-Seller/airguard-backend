const { Model } = require('sequelize');

/** One customer on a deal, in order (position 0 = the main contact, same as deals.contact_id). */
module.exports = (sequelize, DataTypes) => {
  class DealContact extends Model {
    static associate(models) {
      DealContact.belongsTo(models.Deal, { foreignKey: 'dealId', as: 'deal' });
      DealContact.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
    }
  }

  DealContact.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      dealId: { type: DataTypes.UUID, allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'DealContact', tableName: 'deal_contacts', updatedAt: false }
  );

  return DealContact;
};
