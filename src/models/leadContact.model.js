const { Model } = require('sequelize');

/** One customer on a lead, in order (position 0 = the main contact, same as leads.contact_id). */
module.exports = (sequelize, DataTypes) => {
  class LeadContact extends Model {
    static associate(models) {
      LeadContact.belongsTo(models.Lead, { foreignKey: 'leadId', as: 'lead' });
      LeadContact.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
    }
  }

  LeadContact.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      leadId: { type: DataTypes.UUID, allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'LeadContact', tableName: 'lead_contacts', updatedAt: false }
  );

  return LeadContact;
};
